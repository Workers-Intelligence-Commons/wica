import { describe, expect, test } from 'bun:test'
import { AGENTS_RIGHT } from '@workers-intelligence-commons/wica-client/api'
import type { OrgStore, Owner, Placement, Visibility } from '../orgs/port.ts'
import { ok } from '../result.ts'
import { fixedRolesAuthorization } from './adapters/fixed-roles/authorization.ts'
import {
  type Action,
  type Authorization,
  guestOwnerId,
  type PlacedKind,
  type Principal,
  type Resource,
} from './port.ts'

/** The person the instance's setting names among its first admins in every adapter below. */
const FIRST_ADMIN = 'founder'
/** A person the directory deactivated, an admin of `acme` before that. */
const GONE = 'gone'

type Opened = { authorization: Authorization; orgs: OrgStore; close: () => Promise<void> }

const person = (personId: string, rights: readonly string[] = ['wica']): Principal => ({
  kind: 'person',
  personId,
  credential: 'session',
  rights,
})
const agentOf = (personId: string, rights: readonly string[] = ['wica']): Principal => ({
  kind: 'agent',
  agentId: `agent-of-${personId}`,
  personId,
  rights,
})
const guest = (guestId: string): Principal => ({ kind: 'guest', guestId })

const byPerson = (personId: string): Owner => ({ kind: 'person', personId })
const byOrg = (organizationId: string): Owner => ({ kind: 'organization', organizationId })
const privately: Visibility = { level: 'private' }
const toOrg = (organizationId: string): Visibility => ({ level: 'organization', organizationId })
const toAll: Visibility = { level: 'instance' }
const placed = (kind: PlacedKind, owner: Owner, visibility: Visibility): Resource => ({
  kind,
  id: `${kind}-1`,
  placement: { owner, visibility } satisfies Placement,
})

/** Opens an empty store of organizations, which an adapter decides on. */
export type OpenOrgs = () => Promise<{
  readonly orgs: OrgStore
  readonly close: () => Promise<void>
}>

/**
 * Runs the behavior `Authorization` promises against every adapter of the port: the fixed roles of
 * ADR 0020, on each store of organizations given, such as one per dialect.
 */
export function authorizationConformance(stores: Record<string, OpenOrgs>): void {
  const adapters: Record<string, () => Promise<Opened>> = {}
  for (const [store, open] of Object.entries(stores)) {
    adapters[`fixed roles on ${store}`] = async () => {
      const { orgs, close } = await open()
      return { orgs, close, authorization: fixedRoles(orgs) }
    }
  }

  for (const [name, open] of Object.entries(adapters)) {
    describe(`Authorization: ${name}`, () => {
      test("a person does everything with what is theirs, and nothing with another's", async () => {
        const { may, answers, close } = await world(open)
        const space = { kind: 'person', id: 'bob' } as const
        for (const action of [
          'agent.create',
          'conversation.start',
          'settings.manage',
          'secret.manage',
          'machine.manage',
        ] as const)
          expect(await answers([person('bob'), person('ada')], action, space)).toEqual([
            true,
            false,
          ])
        const conversation = placed('conversation', byPerson('bob'), privately)
        for (const action of [
          'conversation.see',
          'conversation.talk',
          'conversation.manage',
          'agent.manage',
        ] as const)
          expect(
            await answers([person('bob'), person('ada'), person('olga')], action, conversation),
          ).toEqual([true, false, false])
        // Administration is never done on a person, even one's own.
        expect(await may(person('bob'), 'quota.set', space)).toBe(false)
        await close()
      })

      test("an organization's roles are nested sets of actions on the organization", async () => {
        const { answers, close } = await world(open)
        const acme = { kind: 'organization', id: 'acme' } as const
        const team = [person('olga'), person('ada'), person('bob'), person('vic'), person('eve')]
        expect(await answers(team, 'organization.see', acme)).toEqual([
          true,
          true,
          true,
          true,
          false,
        ])
        expect(await answers(team, 'agent.create', acme)).toEqual([true, true, true, false, false])
        expect(await answers(team, 'organization.administer', acme)).toEqual([
          true,
          true,
          false,
          false,
          false,
        ])
        expect(await answers(team, 'quota.set', acme)).toEqual([true, true, false, false, false])
        expect(await answers(team, 'organization.own', acme)).toEqual([
          true,
          false,
          false,
          false,
          false,
        ])
        await close()
      })

      test("an organization's resources: viewers see, members use, admins manage", async () => {
        const { answers, close } = await world(open)
        const team = [person('ada'), person('bob'), person('vic'), person('eve')]
        const machine = placed('machine', byOrg('acme'), toOrg('acme'))
        expect(await answers(team, 'machine.use', machine)).toEqual([true, true, false, false])
        expect(await answers(team, 'machine.manage', machine)).toEqual([true, false, false, false])
        const conversation = placed('conversation', byOrg('acme'), toOrg('acme'))
        expect(await answers(team, 'conversation.see', conversation)).toEqual([
          true,
          true,
          true,
          false,
        ])
        expect(await answers(team, 'conversation.talk', conversation)).toEqual([
          true,
          true,
          false,
          false,
        ])
        await close()
      })

      test('sharing with an organization lets its members use, never manage', async () => {
        const { answers, close } = await world(open)
        const connector = placed('connector', byPerson('bob'), toOrg('acme'))
        const who = [person('bob'), person('ada'), person('vic'), person('eve')]
        expect(await answers(who, 'connector.use', connector)).toEqual([true, true, false, false])
        expect(await answers(who, 'connector.manage', connector)).toEqual([
          true,
          false,
          false,
          false,
        ])
        const skill = placed('skill', byPerson('bob'), toOrg('acme'))
        expect(await answers(who, 'skill.use', skill)).toEqual([true, true, false, false])
        expect(await answers(who, 'skill.manage', skill)).toEqual([true, false, false, false])
        await close()
      })

      test("the instance's resources: every person uses them, its admins manage them", async () => {
        const { answers, orgs, close } = await world(open)
        await orgs.setInstanceAdmin('ada', true)
        const model = placed('model', { kind: 'instance' }, toAll)
        const who = [person('ada'), person(FIRST_ADMIN), person('bob'), person('newcomer')]
        expect(await answers(who, 'model.use', model)).toEqual([true, true, true, true])
        expect(await answers(who, 'model.manage', model)).toEqual([true, true, false, false])
        await close()
      })

      test("the instance's admins, stored or named by the setting, administer it and every organization", async () => {
        const { answers, orgs, close } = await world(open)
        await orgs.setInstanceAdmin('bob', true)
        const who = [person('bob'), person(FIRST_ADMIN), person('ada'), person('eve')]
        expect(await answers(who, 'instance.administer', { kind: 'instance' })).toEqual([
          true,
          true,
          false,
          false,
        ])
        expect(
          await answers(who, 'organization.own', { kind: 'organization', id: 'beta' }),
        ).toEqual([true, true, false, false])
        // Administering the instance gives nothing over a person's own resources.
        const conversation = placed('conversation', byPerson('eve'), privately)
        expect(await answers(who, 'conversation.see', conversation)).toEqual([
          false,
          false,
          false,
          true,
        ])
        await orgs.setInstanceAdmin('bob', false)
        expect(await answers(who, 'instance.administer', { kind: 'instance' })).toEqual([
          false,
          true,
          false,
          false,
        ])
        await close()
      })

      test('an agent never does more than its person, nor more than its own rights', async () => {
        const { may, close } = await world(open)
        const acme = { kind: 'organization', id: 'acme' } as const
        expect(await may(agentOf('ada'), 'organization.administer', acme)).toBe(true)
        expect(await may(agentOf('vic'), 'agent.create', acme)).toBe(false)
        const bobs = placed('machine', byPerson('bob'), privately)
        expect(await may(agentOf('bob'), 'machine.use', bobs)).toBe(true)
        expect(await may(agentOf('ada'), 'machine.use', bobs)).toBe(false)
        const narrow = agentOf('bob', ['conversation.see'])
        const own = placed('conversation', byPerson('bob'), privately)
        expect(await may(narrow, 'conversation.see', own)).toBe(true)
        expect(await may(narrow, 'conversation.talk', own)).toBe(false)
        await close()
      })

      test('a deactivated person, and every agent of theirs, may do nothing', async () => {
        const { answers, close } = await world(open)
        const acmeModel = placed('model', byOrg('acme'), toOrg('acme'))
        const acmeSecret = placed('secret', byOrg('acme'), toOrg('acme'))
        const instanceModel = placed('model', { kind: 'instance' }, toAll)
        const own = placed('conversation', byPerson(GONE), privately)
        for (const [action, resource] of [
          ['model.use', acmeModel],
          ['secret.use', acmeSecret],
          ['model.use', instanceModel],
          ['conversation.talk', own],
          ['connector.use', placed('connector', byOrg('acme'), toOrg('acme'))],
          ['agent.create', { kind: 'person', id: GONE }],
        ] as const)
          expect(
            await answers([person(GONE), agentOf(GONE), agentOf('ada')], action, resource),
          ).toEqual([false, false, resource !== own && action !== 'agent.create'])
        await close()
      })

      test("a credential's rights narrow what its person may do", async () => {
        const { may, close } = await world(open)
        const space = { kind: 'person', id: 'ada' } as const
        const key = person('ada', [AGENTS_RIGHT])
        expect(await may(key, 'agent.create', space)).toBe(true)
        expect(await may(key, 'secret.manage', space)).toBe(true)
        expect(await may(key, 'machine.manage', space)).toBe(false)
        const acme = { kind: 'organization', id: 'acme' } as const
        expect(await may(key, 'organization.administer', acme)).toBe(false)
        expect(await may(person('ada'), 'organization.administer', acme)).toBe(true)
        expect(await may(person('ada', []), 'conversation.see', space)).toBe(false)
        await close()
      })

      test("a guest has its own conversations and the instance's model, and nothing else", async () => {
        const { may, close } = await world(open)
        const g = guest('g1')
        const own = { kind: 'person', id: guestOwnerId('g1') } as const
        expect(await may(g, 'conversation.start', own)).toBe(true)
        expect(await may(g, 'conversation.see', own)).toBe(true)
        expect(await may(g, 'agent.create', own)).toBe(false)
        expect(await may(g, 'settings.manage', own)).toBe(false)
        expect(await may(g, 'conversation.start', { kind: 'person', id: guestOwnerId('g2') })).toBe(
          false,
        )
        const conversation = placed('conversation', byPerson(guestOwnerId('g1')), privately)
        expect(await may(g, 'conversation.talk', conversation)).toBe(true)
        expect(await may(g, 'conversation.manage', conversation)).toBe(false)
        expect(await may(g, 'agent.manage', conversation)).toBe(false)
        expect(await may(guest('g2'), 'conversation.see', conversation)).toBe(false)
        expect(await may(g, 'model.use', placed('model', { kind: 'instance' }, toAll))).toBe(true)
        expect(await may(g, 'model.use', placed('model', byOrg('acme'), toAll))).toBe(false)
        expect(
          await may(g, 'conversation.see', placed('conversation', byPerson('bob'), toAll)),
        ).toBe(false)
        await close()
      })

      test('fails with RightsUnavailable when the storage is gone', async () => {
        const { authorization, close } = await open()
        await close()
        const answer = await authorization.may(person('ada'), 'conversation.see', {
          kind: 'person',
          id: 'ada',
        })
        expect(answer.ok ? undefined : answer.failure._tag).toBe('RightsUnavailable')
      })
    })
  }
}

/** The organization `acme` with one person in each role, and `eve` in `beta`. */
async function world(open: () => Promise<Opened>) {
  const opened = await open()
  const { orgs } = opened
  const createdAt = new Date('2026-12-06T10:00:00Z')
  await orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt })
  await orgs.createOrganization({ id: 'beta', name: 'Beta', createdAt })
  await orgs.setMember('acme', { personId: 'olga', role: 'owner' })
  await orgs.setMember('acme', { personId: 'ada', role: 'admin' })
  await orgs.setMember('acme', { personId: 'bob', role: 'member' })
  await orgs.setMember('acme', { personId: 'vic', role: 'viewer' })
  await orgs.setMember('beta', { personId: 'eve', role: 'admin' })
  await orgs.setMember('acme', { personId: GONE, role: 'admin' })
  const may = async (who: Principal, action: Action, resource: Resource) => {
    const answer = await opened.authorization.may(who, action, resource)
    if (!answer.ok) throw new Error(`the rights failed: ${answer.failure._tag}`)
    return answer.value
  }
  /** The answers of each principal, in order, to the same question. */
  const answers = (who: readonly Principal[], action: Action, resource: Resource) =>
    Promise.all(who.map((w) => may(w, action, resource)))
  return { ...opened, may, answers }
}

function fixedRoles(orgs: OrgStore): Authorization {
  return fixedRolesAuthorization({
    orgs,
    firstAdmin: async (personId) => ok(personId === FIRST_ADMIN),
    deactivated: async (personId) => ok(personId === GONE),
  })
}
