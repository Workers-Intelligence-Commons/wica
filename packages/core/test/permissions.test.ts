import { expect, test } from 'bun:test'
import { deciding, CONNECTOR_TOOL_META, MACHINE_TOOL_META } from '../src/permissions/deciding.ts'
import { permissionStore } from '../src/permissions/adapters/store.ts'
import { permissionStoreConformance } from '../src/permissions/conformance.ts'
import type {
  Answer,
  Permission,
  PermissionLevel,
  PermissionTarget,
} from '../src/permissions/port.ts'
import { grantStoreConformance } from '../src/grants/conformance.ts'
import { knowing } from '../src/known-rows.ts'
import { databases, peopled } from './storage.ts'

permissionStoreConformance(databases)
grantStoreConformance(databases)

type Set = Answer | 'above'
const SETS: readonly Set[] = ['no', 'ask', 'yolo', 'above']
/** From the strictest, as the brief orders them. */
const STRICT = ['no', 'ask', 'yolo']
const PLACES = ['instance', 'organization', 'person', 'agent', 'place', 'action'] as const
type Chosen = Readonly<Record<(typeof PLACES)[number], Set>>

const everyChoice = PLACES.reduce<Partial<Chosen>[]>(
  (all, place) => all.flatMap((one) => SETS.map((set) => ({ ...one, [place]: set }))),
  [{}],
) as Chosen[]

/**
 * The rule in one sentence: the most precise answer the person set for the call holds, or what Wica
 * does when they set none, unless the instance or the organization has a stricter one, or has the
 * only one.
 */
function expected(set: Chosen, unset: Answer): Answer {
  const own = [set.action, set.place, set.agent, set.person].find((it) => it !== 'above')
  const held = [own, set.organization, set.instance].filter(
    (it): it is Answer => it !== undefined && it !== 'above',
  )
  return held.toSorted((a, b) => STRICT.indexOf(a) - STRICT.indexOf(b))[0] ?? unset
}

const INSTANCE = { kind: 'instance' } as const
const ORGANIZATION = { kind: 'organization', organizationId: 'acme' } as const
const PERSON = { kind: 'person', personId: 'ada' } as const
const AGENT = { kind: 'agent', agentId: 'a1' } as const

for (const [where, place, meta, input] of [
  ['a service', { connectorId: 'n1' }, { ...CONNECTOR_TOOL_META, connector: 'n1' }, {}],
  ['a machine', { machineId: 'm1' }, MACHINE_TOOL_META, { machine: 'laptop' }],
] as const)
  for (const whose of [PERSON, AGENT])
    test(`every combination of answers on ${where}, its action set for the ${whose.kind}`, async () => {
      const permissions = (set: Chosen): Permission[] =>
        (
          [
            [INSTANCE, {}, set.instance],
            [ORGANIZATION, {}, set.organization],
            [PERSON, {}, set.person],
            [AGENT, {}, set.agent],
            [whose, place, set.place],
            [whose, { ...place, action: 'send' }, set.action],
            // What is set about something else says nothing of this call.
            [whose, { action: 'other' }, 'no'],
            [AGENT, { machineId: 'm2' }, 'no'],
            [PERSON, { connectorId: 'n2' }, 'yolo'],
          ] satisfies [PermissionLevel, PermissionTarget, Set][]
        ).flatMap(([level, on, answer]) => (answer === 'above' ? [] : [{ level, on, answer }]))
      let set: Chosen = everyChoice[0] as Chosen
      const { decide } = deciding({
        store: { reaching: async () => ({ ok: true, value: permissions(set).toReversed() }) },
        machineOf: async (_person, machine) => ({
          ok: true,
          value: machine === 'laptop' ? 'm1' : null,
        }),
      })
      const wrong: object[] = []
      expect(everyChoice).toHaveLength(4 ** 6)
      for (const chosen of everyChoice)
        for (const unset of ['ask', 'yolo'] as const) {
          set = chosen
          const given = await decide(
            { personId: 'ada', organizationId: 'acme', agentId: 'a1' },
            { tool: where === 'a service' ? 'mail__send' : 'send', input, meta },
            unset,
          )
          const answer = given.ok ? given.value.answer : 'failed'
          if (answer !== expected(set, unset)) wrong.push({ ...set, unset, answer })
        }
      expect(wrong).toEqual([])
    })

test('a program goes ahead by its own answer alone, and follows the refusals of its person', async () => {
  const { db, close } = await peopled.sqlite()
  await knowing(db, { keys: { k1: 'ada' }, machines: { m1: 'ada' } })
  const store = permissionStore(db)
  const { decide } = deciding({ store })
  const program = { kind: 'key', id: 'k1' } as const
  for (const person of SETS)
    for (const own of SETS) {
      await store.set(PERSON, {}, person === 'above' ? null : person)
      await store.set(
        { kind: 'program', personId: 'ada', program },
        {},
        own === 'above' ? null : own,
      )
      const given = await decide(
        { personId: 'ada', organizationId: null, program },
        { tool: 'set_theme', input: {}, meta: {} },
        'ask',
      )
      const wanted = own === 'above' ? (person === 'no' ? 'no' : 'ask') : own
      expect([person, own, given.ok && given.value.answer]).toEqual([person, own, wanted])
    }
  await close()
})
