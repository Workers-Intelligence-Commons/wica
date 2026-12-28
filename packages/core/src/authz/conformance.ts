import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import { AGENTS_RIGHT } from '@workers-intelligence-commons/wica-client/api'
import type { OrgStore, Owner, Placement, Visibility } from '../orgs/port.ts'
import { ok } from '../result.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { fixedRolesAuthorization } from './adapters/fixed-roles/authorization.ts'
import { postgresRuleStore } from './adapters/postgres/store.ts'
import { sqliteRuleStore } from './adapters/sqlite/store.ts'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import {
  type AccessStore,
  type Action,
  asPerson,
  type Authorization,
  cascade,
  delegate,
  EVERY_GRANT,
  type Grants,
  grantsGive,
  modelAccessId,
  narrower,
  overlaid,
  type PlacedKind,
  type Principal,
  type Resource,
  type RuleStore,
  type TimedRule,
} from './port.ts'

/** A person the storage holds among the instance's administrators in every world below. */
const FIRST_ADMIN = 'founder'
/** A person the directory deactivated, an admin of `acme` before that. */
const GONE = 'gone'

const atHour = (hour: number) => new Date(Date.UTC(2026, 11, 19, hour))
const untilHour = (hour: number) => atHour(hour).toISOString()
const givesAt = (grants: Grants, hour: number) => grantsGive(grants, 'machine', 'm1', atHour(hour))

/** `first`, with the machine given, or taken away, until that hour over what it holds. */
const over = (first: Grants, hour: number, given: boolean): Grants => ({
  ...first,
  temporary: overlaid(first.temporary ?? [], {
    kind: 'machine',
    id: 'm1',
    given,
    until: untilHour(hour),
  }),
})
/** Whether the machine is given at each of these hours. */
const seen = (grants: Grants) => [9, 11, 13, 15].map((hour) => givesAt(grants, hour))

/** Every grant, but for one machine given, or taken away, until that hour. */
const one = (hour: number, given = true): Grants => ({
  ...EVERY_GRANT,
  machine: given ? [] : ['m1'],
  temporary: [{ kind: 'machine', id: 'm1', given, until: untilHour(hour) }],
})

type Opened = {
  authorization: Authorization
  orgs: OrgStore
  access: AccessStore
  close: () => Promise<void>
}

const person = (personId: string, rights: readonly string[] = ['wica']): Principal => ({
  kind: 'person',
  personId,
  credential: 'session',
  rights,
})
const agentOf = (
  personId: string,
  rights: readonly string[] = ['wica'],
  grants: Grants = EVERY_GRANT,
): Principal => ({
  kind: 'agent',
  agentId: `agent-of-${personId}`,
  personId,
  rights,
  grants,
})
const GUESTS = ['g1', 'g2']

/** A guest: a person created without an account yet, signed in by its key (ADR 0040). */
const guest = (guestId: string): Principal => asPerson(guestId)

const byPerson = (personId: string): Owner => ({ kind: 'person', personId })
const byOrg = (organizationId: string): Owner => ({ kind: 'organization', organizationId })
const privately: Visibility = { level: 'private' }
const toOrg = (organizationId: string): Visibility => ({ level: 'organization', organizationId })
const toAll: Visibility = { level: 'instance' }
const placed = (
  kind: PlacedKind,
  owner: Owner,
  visibility: Visibility,
  id = `${kind}-1`,
  madeFor?: string,
): Resource => ({
  kind,
  id,
  placement: { owner, visibility } satisfies Placement,
  ...(madeFor === undefined ? {} : { madeFor }),
})

/** Every kind of resource that has an owner and a visibility, but conversations, never shared. */
const SHARED_KINDS = ['connector', 'machine', 'skill', 'model', 'secret'] as const

/** Grants that name only machines. */
const only = (machine: readonly string[] | null): Grants => ({ ...EVERY_GRANT, machine })

/** Opens an empty store of organizations, which an adapter decides on. */
export type OpenOrgs = () => Promise<{
  readonly orgs: OrgStore
  readonly access: AccessStore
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
      const { orgs, access, close } = await open()
      return { orgs, access, close, authorization: fixedRoles(orgs, access) }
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

      test("the instance's admins, which the storage alone holds, administer it and every organization", async () => {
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

      test('one rule places every kind of resource: an owner one holds, shared as far as one administers', async () => {
        const { may, close } = await world(open)
        // bob is a member of acme, ada an admin of it, olga its owner, FIRST_ADMIN the instance's.
        // A room follows the same rule as any other thing (ADR 0082).
        for (const kind of [...SHARED_KINDS, 'conversation'] as const) {
          const place = (who: Principal, owner: Owner, visibility: Visibility) =>
            may(who, 'resource.place', placed(kind, owner, visibility))
          // A person keeps their own resource to themselves, and never places another's.
          expect(await place(person('bob'), byPerson('bob'), privately)).toBe(true)
          expect(await place(person('ada'), byPerson('bob'), privately)).toBe(false)
          // Sharing with an organization takes an admin or owner of it, for every kind.
          expect(await place(person('bob'), byPerson('bob'), toOrg('acme'))).toBe(false)
          expect(await place(person('ada'), byPerson('ada'), toOrg('acme'))).toBe(true)
          expect(await place(person('olga'), byPerson('olga'), toOrg('acme'))).toBe(true)
          expect(await place(person('eve'), byPerson('eve'), toOrg('acme'))).toBe(false)
          expect(await place(person('ada'), byOrg('acme'), toOrg('acme'))).toBe(true)
          expect(await place(person('bob'), byOrg('acme'), toOrg('acme'))).toBe(false)
          // Sharing with the whole instance takes an administrator of the instance, for every kind.
          expect(await place(person('ada'), byPerson('ada'), toAll)).toBe(false)
          expect(await place(person('ada'), byOrg('acme'), toAll)).toBe(false)
          expect(await place(person(FIRST_ADMIN), byPerson(FIRST_ADMIN), toAll)).toBe(true)
          expect(await place(person(FIRST_ADMIN), { kind: 'instance' }, toAll)).toBe(true)
          expect(await place(person('olga'), { kind: 'instance' }, toAll)).toBe(false)
          // An agent places what its person may, where they may (ADR 0056), and a guest nothing.
          expect(await place(agentOf('ada'), byPerson('ada'), privately)).toBe(true)
          expect(await place(agentOf('ada'), byPerson('bob'), privately)).toBe(false)
          expect(await place(agentOf('bob'), byOrg('acme'), toOrg('acme'))).toBe(false)
          expect(await place(agentOf('ada'), byOrg('acme'), toAll)).toBe(false)
          expect(await place(guest('g1'), byPerson('g1'), privately)).toBe(false)
        }
        await close()
      })

      test('an agent uses only the resources its person gave it, and one an agent makes only what its maker has', async () => {
        const { may, close } = await world(open)
        const m1 = placed('machine', byPerson('bob'), privately, 'm1')
        const m2 = placed('machine', byPerson('bob'), privately, 'm2')
        const s1 = placed('skill', byPerson('bob'), privately, 's1')
        const access = modelAccessId({ kind: 'instance' }, 'test')
        const model = placed('model', { kind: 'instance' }, toAll, access)
        const given: Grants = { connector: [], machine: ['m1'], skill: [], model: [access] }
        const agent = agentOf('bob', ['wica'], given)
        expect(await may(person('bob'), 'machine.use', m2)).toBe(true)
        expect(await may(agent, 'machine.use', m1)).toBe(true)
        expect(await may(agent, 'machine.use', m2)).toBe(false)
        // Managing follows what was given as using does.
        expect(await may(agent, 'machine.manage', m1)).toBe(true)
        expect(await may(agent, 'machine.manage', m2)).toBe(false)
        expect(await may(agent, 'skill.use', s1)).toBe(false)
        expect(await may(agent, 'model.use', model)).toBe(true)
        // A grant gives nothing the person may not use: ada's agent given bob's machine gets nothing.
        expect(await may(agentOf('ada', ['wica'], given), 'machine.use', m1)).toBe(false)
        // Given none, it does nothing with its person's machines as a whole either.
        const bobs = { kind: 'person', id: 'bob' } as const
        const none = agentOf('bob', ['wica'], { ...given, machine: [] })
        const soon = [{ kind: 'machine', id: 'm1', given: true, until: '2999-01-01T00:00:00Z' }]
        const lent = agentOf('bob', ['wica'], { ...given, machine: [], temporary: soon } as Grants)
        expect(await may(none, 'machine.manage', bobs)).toBe(false)
        expect(await may(agent, 'machine.manage', bobs)).toBe(true)
        expect(await may(lent, 'machine.manage', bobs)).toBe(true)
        expect(await may(none, 'connector.manage', bobs)).toBe(true)
        // An agent another makes asks for more than its maker has, and gets their intersection.
        const child = delegate({ grants: given }, { ...EVERY_GRANT, machine: ['m1', 'm2'] })
        expect(child).toEqual({ connector: [], machine: ['m1'], skill: [], model: [access] })
        expect(await may(agentOf('bob', ['wica'], child), 'machine.use', m2)).toBe(false)
        // `null`, every resource of a kind, narrows to the other side's list.
        expect(narrower(only(null), only(['a'])).machine).toEqual(['a'])
        expect(narrower(only(['a', 'b']), only(null)).machine).toEqual(['a', 'b'])
        expect(narrower(only(['a', 'b']), only(['b', 'c'])).machine).toEqual(['b'])
        expect(narrower(EVERY_GRANT, EVERY_GRANT)).toEqual(EVERY_GRANT)
        await close()
      })

      test('what is given or taken until a moment ends then, and an agent made by another never keeps it longer', async () => {
        expect([givesAt(one(12), 11), givesAt(one(12), 12)]).toEqual([true, false])
        expect([givesAt(one(12, false), 11), givesAt(one(12, false), 12)]).toEqual([false, true])
        // Both sides must give it: the first end is the end.
        const child = narrower(one(12), one(14))
        expect([givesAt(child, 11), givesAt(child, 12), givesAt(child, 13)]).toEqual([
          true,
          false,
          false,
        ])
        const wide = narrower(one(12), EVERY_GRANT)
        expect([givesAt(wide, 11), givesAt(wide, 12)]).toEqual([true, false])
        const taken = narrower(one(12, false), EVERY_GRANT)
        expect([givesAt(taken, 11), givesAt(taken, 12)]).toEqual([false, true])
      })

      test('what is given and taken over one another ends one by one, for an agent made by another too', async () => {
        // Given until 14 over a list without it, then taken away until 10.
        const given = over(one(14), 10, false)
        expect(seen(given)).toEqual([false, true, true, false])
        expect(seen(narrower(given, EVERY_GRANT))).toEqual([false, true, true, false])
        expect(seen(narrower(given, one(12)))).toEqual([false, true, false, false])
        // One that ends later than those below it covers them all.
        expect(seen(over(given, 16, true))).toEqual([true, true, true, true])
      })

      test('a guest counts its messages a day, and a person does not', async () => {
        const { authorization, close } = await world(open)
        expect(await authorization.limits(guest('g1'))).toMatchObject({
          value: { dailyMessages: 20 },
        })
        for (const who of [person('ada'), agentOf('ada')])
          expect(await authorization.limits(who)).toMatchObject({ value: { dailyMessages: null } })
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
        const own = { kind: 'person', id: 'g1' } as const
        expect(await may(g, 'conversation.start', own)).toBe(true)
        expect(await may(g, 'conversation.see', own)).toBe(true)
        expect(await may(g, 'agent.create', own)).toBe(false)
        expect(await may(g, 'settings.manage', own)).toBe(false)
        expect(await may(g, 'conversation.start', { kind: 'person', id: 'g2' })).toBe(false)
        const conversation = placed('conversation', byPerson('g1'), privately)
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

      test('a viewer of an organization reads what they made for it, and writes in it again as a member', async () => {
        const { may, answers, orgs, close } = await world(open)
        const actions = [
          'conversation.see',
          'conversation.talk',
          'conversation.manage',
          'agent.manage',
          'agent.tools',
        ] as const
        const made = placed('conversation', byPerson('bob'), privately, 'agent-1', 'acme')
        const elsewhere = placed('conversation', byPerson('bob'), privately, 'agent-2', 'beta')
        const hers = placed('conversation', byPerson('bob'), privately, 'agent-3')
        const bob = [person('bob'), agentOf('bob')]
        const asked = async (resource: Resource) =>
          await Promise.all(actions.map((action) => answers(bob, action, resource)))
        const everything = actions.map(() => [true, true])
        const reading = actions.map((_, i) => (i === 0 ? [true, true] : [false, false]))
        expect(await asked(made)).toEqual(everything)
        await orgs.setMember('acme', { personId: 'bob', role: 'viewer' })
        expect(await asked(made)).toEqual(reading)
        // What is made for no organization, or for one where they are no viewer, stays theirs.
        expect(await asked(elsewhere)).toEqual(everything)
        expect(await asked(hers)).toEqual(everything)
        // Another person's rights are theirs alone.
        expect(await may(person('ada'), 'conversation.see', made)).toBe(false)
        await orgs.setMember('acme', { personId: 'bob', role: 'member' })
        expect(await asked(made)).toEqual(everything)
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
  await orgs.setInstanceAdmin(FIRST_ADMIN, true)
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

function fixedRoles(orgs: OrgStore, access: AccessStore): Authorization {
  return fixedRolesAuthorization({
    orgs,
    access,
    guest: async (personId) => ok(GUESTS.includes(personId)),
    deactivated: async (personId) => ok(personId === GONE),
  })
}

const rule = (
  answer: 'allow' | 'deny' | 'pending',
  tool: string,
  name: string = answer,
): PermissionRule =>
  answer === 'deny' ? { name, tool, answer, reason: `${name} denies` } : { name, tool, answer }
const call = (tool: string) => ({ conversationId: 'c1', tool, input: {} }) as never

/**
 * The cascade of rules on tool calls (ADR 0040), a pure function every platform shares: instance,
 * organization, person, agent, each one only stricter than the levels above it.
 */
export function ruleCascadeConformance(): void {
  describe('the cascade of rules on tool calls', () => {
    const otherwise = { answer: 'pending', decidedBy: 'wica' } as const
    test('a level below can only make the answer stricter', () => {
      const instance = [rule('allow', 'shell', 'instance')]
      const own = [rule('deny', 'shell', 'person')]
      expect(cascade([instance, [], own, []], call('shell'), [], otherwise).answer).toBe('deny')
      // A person who allows what the instance denies is still denied.
      expect(
        cascade(
          [[rule('deny', 'shell')], [], [rule('allow', 'shell')], []],
          call('shell'),
          [],
          otherwise,
        ).answer,
      ).toBe('deny')
      // An agent may ask where its person allows, never allow where its person asks.
      expect(
        cascade(
          [[], [], [rule('allow', 'shell')], [rule('pending', 'shell')]],
          call('shell'),
          [],
          otherwise,
        ).answer,
      ).toBe('pending')
      expect(
        cascade(
          [[], [], [rule('pending', 'shell')], [rule('allow', 'shell')]],
          call('shell'),
          [],
          otherwise,
        ).answer,
      ).toBe('pending')
      // An organization's ask stands over its member's allow.
      expect(
        cascade(
          [[], [rule('pending', 'shell')], [rule('allow', 'shell')], []],
          call('shell'),
          [],
          otherwise,
        ).answer,
      ).toBe('pending')
    })
    test('a rule of one program answers its calls alone', () => {
      const rules: TimedRule[] = [{ answer: 'allow', tool: 'shell', program: 'client:c1' }]
      const askedBy = (program?: string) =>
        cascade(
          [rules],
          { ...(call('shell') as object), ...(program ? { program } : {}) } as never,
          [],
          otherwise,
        ).answer
      expect(askedBy('client:c1')).toBe('allow')
      expect(askedBy('client:c2')).toBe('pending')
      expect(askedBy()).toBe('pending')
    })

    test('a rule with an end answers until it, and the one it replaced answers again after', () => {
      const ends = '2026-12-19T12:00:00.000Z'
      const rules: TimedRule[] = [
        { answer: 'allow', until: ends },
        { answer: 'deny', reason: 'No.' },
      ]
      const askedAt = (at: string) =>
        cascade([rules], { ...(call('shell') as object), at } as never, [], {
          answer: 'pending',
          decidedBy: 'nobody',
        }).answer
      expect(askedAt('2026-12-19T11:59:59.999Z')).toBe('allow')
      expect(askedAt(ends)).toBe('deny')
    })

    test('at each level the first rule that matches answers, and the defaults answer last', () => {
      const own = [rule('allow', 'shell'), rule('deny', 'shell')]
      expect(cascade([own], call('shell'), [], otherwise).answer).toBe('allow')
      expect(cascade([[]], call('read'), [rule('allow', 'read')], otherwise).answer).toBe('allow')
      expect(
        cascade([[rule('deny', 'read')]], call('read'), [rule('allow', 'read')], otherwise).answer,
      ).toBe('deny')
      expect(cascade([[], []], call('write'), [], otherwise)).toEqual(otherwise)
    })
  })
}

/** Runs the behavior `RuleStore` promises against every adapter of the port, D1 included. */
export function ruleStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
  const adapters: Record<string, () => Promise<{ store: RuleStore; close: () => Promise<void> }>> =
    {
      postgres: async () => {
        const { db, close } = await databases.postgres()
        return { store: postgresRuleStore(db), close }
      },
      sqlite: async () => {
        const { db, close } = await databases.sqlite()
        return { store: sqliteRuleStore(db), close }
      },
      d1: async () => {
        const { db, close } = await databases.d1()
        return { store: sqliteRuleStore(db), close }
      },
    }
  const at = new Date('2026-12-09T10:00:00Z')
  for (const [name, open] of Object.entries(adapters)) {
    describe(`RuleStore: ${name}`, () => {
      test("keeps each level's rules apart, in order, and replaces them whole", async () => {
        const { store, close } = await open()
        const read = async (level: string) => {
          const found = await store.rules(level)
          if (!found.ok) throw new Error('the rules could not be read')
          return found.value
        }
        expect(await read('instance')).toEqual([])
        const instance = [rule('deny', 'shell'), rule('pending', 'write')]
        expect((await store.setRules('instance', instance, at)).ok).toBe(true)
        expect((await store.setRules('organization:acme', [rule('allow', 'read')], at)).ok).toBe(
          true,
        )
        expect(await read('instance')).toEqual(instance)
        expect(await read('organization:acme')).toEqual([rule('allow', 'read')])
        expect(await read('organization:beta')).toEqual([])
        expect((await store.setRules('instance', [], at)).ok).toBe(true)
        expect(await read('instance')).toEqual([])
        await close()
      })

      test('fails with StorageUnavailable when the storage is gone', async () => {
        const { store, close } = await open()
        await close()
        const found = await store.rules('instance')
        expect(found.ok ? undefined : found.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
