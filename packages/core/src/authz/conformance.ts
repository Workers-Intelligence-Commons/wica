import { describe, expect, test } from 'bun:test'
import { AGENTS_RIGHT } from '@workers-intelligence-commons/wica-client/api'
import type { OrgStore, Owner, Placement, Visibility } from '../orgs/port.ts'
import { ok } from '../result.ts'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { accessStore } from './adapters/access.ts'
import { fixedRolesAuthorization } from './adapters/fixed-roles/authorization.ts'
import {
  type Access,
  type AccessLevel,
  type AccessStore,
  type AccessTo,
  SHARED_KINDS as SHARED,
  type Action,
  asPerson,
  type Authorization,
  delegate,
  EVERY_GRANT,
  type Grants,
  modelAccessId,
  narrower,
  type PlacedKind,
  type Principal,
  type Resource,
} from './port.ts'

/** A person the storage holds among the instance's administrators in every world below. */
const FIRST_ADMIN = 'founder'
/** A person the directory deactivated, an admin of `acme` before that. */
const GONE = 'gone'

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
/** An agent of Bob in a turn that these people asked for. */
const askedOfBobs = (...askedBy: string[]) => ({ ...agentOf('bob'), agentId: 'agent', askedBy })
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
        expect(await may(none, 'machine.manage', bobs)).toBe(false)
        expect(await may(agent, 'machine.manage', bobs)).toBe(true)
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

      test('an agent someone else asks keeps itself and what it was given, and reaches the rest as they do', async () => {
        const { may, close } = await world(open)
        const own = { ...placed('conversation', byPerson('bob'), privately), id: 'agent' } as const
        const other = placed('conversation', byPerson('bob'), privately)
        const machine = placed('machine', byPerson('bob'), privately)
        const acme = { kind: 'organization', id: 'acme' } as const
        const space = { kind: 'person', id: 'bob' } as const
        for (const [action, resource, mine, eves, adas] of [
          ['conversation.see', own, true, true, true],
          ['conversation.talk', own, true, true, true],
          ['agent.manage', own, true, false, false],
          ['conversation.see', other, true, false, false],
          ['machine.use', machine, true, true, true],
          ['machine.manage', machine, true, false, false],
          ['note.read', space, true, true, true],
          ['note.write', space, true, false, false],
          ['settings.manage', space, true, false, false],
          ['agent.create', acme, true, false, true],
        ] as const) {
          const got = [
            await may(askedOfBobs(), action, resource),
            await may(askedOfBobs('eve'), action, resource),
            await may(askedOfBobs('ada'), action, resource),
            await may(askedOfBobs('ada', 'eve'), action, resource),
          ]
          expect([action, ...got]).toEqual([action, mine, eves, adas, eves && adas])
        }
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

      test("a guest starts nothing, and keeps the conversations it had and the instance's model", async () => {
        const { may, close } = await world(open)
        const g = guest('g1')
        const own = { kind: 'person', id: 'g1' } as const
        // Nobody is a guest except by a link, to a room of someone else (ADR 0087).
        expect(await may(g, 'conversation.start', own)).toBe(false)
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

const audience = (personId: string, ...organizationIds: readonly string[]) => ({
  personId,
  organizationIds,
})

/** Runs the behavior `AccessStore` promises on every database, D1 included (ADR 0082). */
export function accessStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare, {
    machines: { thing: 'ada', other: 'ada' },
    connectors: { thing: 'ada', other: 'ada' },
    skills: { thing: 'ada', other: 'ada' },
    models: { thing: 'ada', other: 'ada' },
    rooms: { thing: 'ada', other: 'ada' },
    banks: { thing: 'ada', other: 'ada' },
  })
  const adapters = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: accessStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: accessStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: accessStore(db), close }
    },
  }
  const at = new Date('2026-12-28T10:00:00Z')
  const bob = { kind: 'person', personId: 'bob' } as const
  const acme = { kind: 'organization', organizationId: 'acme' } as const
  const everyone = { kind: 'everyone' } as const
  const gives = (to: AccessTo, level: AccessLevel): Access => ({
    to,
    level,
    givenBy: 'ada',
    givenAt: at,
  })

  const givenOf = (to: AccessTo, by: string) => ({ ...gives(to, 'use'), givenBy: by })

  for (const [name, open] of Object.entries(adapters))
    describe(`AccessStore: ${name}`, () => {
      test('gives each kind of thing at one level to each one, and takes back that one alone', async () => {
        const { store, close } = await open()
        for (const kind of SHARED) {
          const give = (access: Access) =>
            store.give(kind, 'thing', access, kind === 'folder' ? 'thing' : undefined)
          for (const access of [gives(bob, 'see'), gives(acme, 'use'), gives(everyone, 'see')])
            expect(await give(access)).toEqual({ ok: true, value: undefined })
          expect((await give(gives(bob, 'manage'))).ok).toBe(true)
          expect(await store.of(kind, 'thing')).toEqual({
            ok: true,
            value: [gives(everyone, 'see'), gives(acme, 'use'), gives(bob, 'manage')],
          })
          expect(await store.of(kind, 'other')).toEqual({ ok: true, value: [] })
          expect(await store.take(kind, 'thing', acme)).toEqual({ ok: true, value: true })
          expect(await store.take(kind, 'thing', acme)).toEqual({ ok: true, value: false })
          expect(await store.of(kind, 'thing')).toEqual({
            ok: true,
            value: [gives(everyone, 'see'), gives(bob, 'manage')],
          })
        }
        await close()
      })

      test('remembers what someone gave from an access of theirs, until it is given for the owner', async () => {
        const { store, close } = await open()
        for (const kind of SHARED) {
          const give = (access: Access) =>
            store.give(kind, 'thing', access, kind === 'folder' ? 'thing' : undefined)
          const further = { ...gives(acme, 'use'), givenBy: 'bob', fromAccess: true } as const
          await give(gives(bob, 'manage'))
          await give(further)
          expect(await store.of(kind, 'thing')).toEqual({
            ok: true,
            value: [further, gives(bob, 'manage')],
          })
        }
        const given = { ok: true, value: SHARED.map((kind) => ({ kind, id: 'thing' })) } as const
        expect(await store.givenFromAccess('bob')).toEqual(given)
        expect(await store.givenFromAccess('ada')).toEqual({ ok: true, value: [] })
        await store.give('skill', 'thing', { ...gives(acme, 'use'), givenBy: 'bob' })
        expect(await store.givenFromAccess('bob')).toEqual({
          ok: true,
          value: given.value.filter(({ kind }) => kind !== 'skill'),
        })
        await close()
      })

      test('keeps what each person gave the same ones apart, and takes back one or all', async () => {
        const { store, close } = await open()
        for (const kind of SHARED) {
          const give = (access: Access) =>
            store.give(kind, 'thing', access, kind === 'folder' ? 'thing' : undefined)
          const kept = async () => {
            const found = await store.of(kind, 'thing')
            return found.ok ? found.value.map(({ level, givenBy }) => [givenBy, level]) : null
          }
          const eve = { kind: 'person', personId: 'eve' } as const
          await give(gives(eve, 'see'))
          await give({ ...gives(eve, 'manage'), givenBy: 'bob', fromAccess: true })
          await give({ ...gives(eve, 'use'), givenBy: null })
          await give({ ...gives(eve, 'see'), givenBy: null })
          expect(await kept()).toEqual([
            [null, 'see'],
            ['ada', 'see'],
            ['bob', 'manage'],
          ])
          expect(await store.take(kind, 'thing', eve, 'ada')).toEqual({ ok: true, value: true })
          expect(await store.take(kind, 'thing', eve, 'ada')).toEqual({ ok: true, value: false })
          expect(await kept()).toEqual([
            [null, 'see'],
            ['bob', 'manage'],
          ])
          expect(await store.take(kind, 'thing', eve)).toEqual({ ok: true, value: true })
          expect(await kept()).toEqual([])
        }
        await close()
      })

      test('says what reaches someone: theirs, their organizations and everyone, and no more', async () => {
        const { store, close } = await open()
        await store.give('machine', 'thing', gives(bob, 'see'))
        await store.give('machine', 'thing', gives(acme, 'use'))
        await store.give('skill', 'other', gives(everyone, 'use'))
        const reaching = async (who: ReturnType<typeof audience>) => {
          const found = await store.reaching('machine', 'thing', who)
          return found.ok ? found.value.map(({ level }) => level).toSorted() : null
        }
        expect(await reaching(audience('bob', 'acme', 'beta'))).toEqual(['see', 'use'])
        expect(await reaching(audience('eve', 'acme'))).toEqual(['use'])
        expect(await reaching(audience('eve', 'beta'))).toEqual([])
        const shared = async (who: ReturnType<typeof audience>) => {
          const found = await store.sharedWith(who)
          return found.ok ? found.value.map(({ kind, id }) => `${kind} ${id}`).toSorted() : null
        }
        expect(await shared(audience('bob'))).toEqual(['machine thing', 'skill other'])
        expect(await shared(audience('eve'))).toEqual(['skill other'])
        await close()
      })

      test('shares only what exists, with someone who exists', async () => {
        const { store, close } = await open()
        const unknown = { ok: false, failure: { _tag: 'NotFound' } } as const
        expect(await store.give('skill', 'gone', gives(bob, 'see'))).toEqual(unknown)
        const nobody = { kind: 'person', personId: 'nobody' } as const
        expect(await store.give('skill', 'thing', gives(nobody, 'see'))).toEqual(unknown)
        const nowhere = { kind: 'organization', organizationId: 'nowhere' } as const
        expect(await store.give('skill', 'thing', gives(nowhere, 'see'))).toEqual(unknown)
        expect(await store.of('skill', 'thing')).toEqual({ ok: true, value: [] })
        await close()
      })

      test('takes back, of what someone owns, all another one has and gave, whoever gave it', async () => {
        const { store, close } = await open()
        const cy = { kind: 'person', personId: 'cy' } as const
        for (const kind of SHARED)
          for (const access of [givenOf(bob, 'cy'), givenOf(cy, 'bob'), givenOf(acme, 'bob')])
            await store.give(kind, 'thing', access, kind === 'folder' ? 'thing' : undefined)
        await store.give('skill', 'other', givenOf(acme, 'ada'))
        const nothing = await store.part('cy', 'bob')
        expect(nothing).toEqual({ ok: true, value: [] })
        const taken = await store.part('ada', 'bob')
        // What is shared with many stays, and is named: the person may have reached it too.
        const other = { kind: 'skill', id: 'other' } as const
        const things = SHARED.map((kind) => ({ kind, id: 'thing' }))
        expect(taken).toMatchObject({ ok: true, value: { length: things.length + 1 } })
        expect(taken).toMatchObject({ value: expect.arrayContaining([...things, other]) })
        for (const kind of SHARED)
          expect(await store.of(kind, 'thing')).toEqual({ ok: true, value: [] })
        expect(await store.of('skill', 'other')).toMatchObject({ value: [{ to: acme }] })
        await close()
      })

      test('forgets a folder that is gone with who it was shared with', async () => {
        const { store, close } = await open()
        await store.give('folder', 'trip', gives(bob, 'see'), 'thing')
        await store.give('folder', 'bills', gives(bob, 'see'), 'thing')
        expect(await store.forgetFolders(['trip'])).toEqual({ ok: true, value: undefined })
        expect(await store.of('folder', 'trip')).toEqual({ ok: true, value: [] })
        expect(await store.of('folder', 'bills')).toMatchObject({ value: [{ to: bob }] })
        await close()
      })
    })
}
