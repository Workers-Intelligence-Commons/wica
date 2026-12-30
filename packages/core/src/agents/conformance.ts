import { afterAll, describe, expect, test } from 'bun:test'
import { CAST, type Known, withCast } from '../known-rows.ts'
import { journalFromPromise, type PromiseJournal } from '@workers-intelligence-commons/harness'
import { journalConformance, runSuite } from '@workers-intelligence-commons/testing'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { NO_GRANT } from '../authz/port.ts'
import type { ConformanceDatabases, PostgresDatabase, SqliteSyncDatabase } from '../storage.ts'
import { fail, ok } from '../result.ts'
import { FIRST, type Look } from '../look/port.ts'
import type { Machine, MachineLinks } from '../machines/port.ts'
import type { SyncLog, SyncLogOn } from '../sync/port.ts'
import { emailChannel } from './adapters/email/channel.ts'
import { ntfyChannel } from './adapters/ntfy/channel.ts'
import { openAiEmbeddings } from './adapters/openai-embeddings/embeddings.ts'
import { postgresJournal } from './adapters/postgres/journal.ts'
import { postgresAgentStore } from './adapters/postgres/store.ts'
import { sqliteJournal } from './adapters/sqlite/journal.ts'
import { sqliteAgentStore } from './adapters/sqlite/store.ts'
import { computerChannel } from './adapters/computer/channel.ts'
import { webPushChannel } from './adapters/web-push/channel.ts'
import type {
  AgentStore,
  Check,
  CheckChange,
  CheckRun,
  Conversation,
  ChannelTarget,
  Embeddings,
  Notification,
  NotificationChannel,
  Timer,
  Wake,
} from './port.ts'

/** The sync log of each dialect, which the agents' storage writes the index and journals to. */
export type SyncLogs = {
  readonly postgres: SyncLogOn<PostgresDatabase>
  readonly sqlite: SyncLogOn<SqliteSyncDatabase>
}

type Opened<T> = { value: T; log: SyncLog; close: () => Promise<void> }

/** Those the suites speak of; each conversation makes its own room, so none is there before. */
const AGENTS_CAST: Known = {
  ...CAST,
  people: [...CAST.people, 'guest:x', 'guest:y'],
  rooms: {},
}

/**
 * The agents' storage whose adapters run apart from the suite, such as inside a Durable Object in
 * Miniflare (ADR 0031), by name: each call opens a new, empty one, whose `changed` hears each
 * stream a write woke.
 */
export type RemoteAgentsStorage = Readonly<
  Record<
    string,
    (
      changed: ((stream: string) => Promise<void>) | undefined,
      known: Known,
    ) => Promise<{
      readonly store: AgentStore
      readonly journal: PromiseJournal
      readonly log: SyncLog
      readonly close: () => Promise<void>
    }>
  >
>

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 5, 10, minutes))

const agent = (overrides: Partial<Conversation> = {}): Conversation => ({
  id: 'a1',
  owner: 'ada',
  organizationId: null,
  agent: 'agent',
  madeBy: null,
  place: null,
  title: 'Paperwork',
  instructions: 'Keep the papers in order.',
  model: null,
  reasoning: null,
  toolMode: 'fixed',
  stopped: false,
  webhookToken: null,
  rewrites: 0,
  branch: 0,
  branches: [],
  earlier: [],
  grants: NO_GRANT,
  toolsChanged: false,
  folder: null,
  favorite: false,
  hidden: false,
  sheet: null,
  look: null,
  createdAt: at(0),
  deletedAt: null,
  ...overrides,
})

/** A channel of `ada` with the agent a1, and the seat of a1 in it (ADR 0057). */
const aChannel = (overrides: Partial<Conversation> = {}): Conversation =>
  agent({
    id: 'ch1',
    agent: 'channel',
    title: 'Garden meeting',
    place: {
      kind: 'channel',
      members: ['a1'],
      between: false,
      replies: 0,
      held: null,
    },
    ...overrides,
  })
const seat = agent({
  id: 'ch1:a1',
  agent: 'seat',
  title: 'Garden meeting',
  place: { kind: 'seat', channel: 'ch1', agent: 'a1' },
})

const message = (text: string, key?: string): Wake => ({
  source: { kind: 'person' },
  input: { type: 'message', parts: [{ type: 'text', text }] },
  ...(key === undefined ? {} : { key }),
})

const timer = (overrides: Partial<Timer> = {}): Timer => ({
  id: 't1',
  agentId: 'a1',
  setBy: 'agent',
  askedBy: null,
  note: 'check the mail',
  nextAt: at(30),
  everyMs: null,
  movedFrom: null,
  ...overrides,
})

/** A run that waits for the person, after a call it made. */
const waitingRun: CheckRun = {
  id: 'r1',
  at: at(10),
  state: 'waiting',
  tries: 0,
  stops: 0,
  sealed: 'sealed',
  asks: ['r1:0'],
  answered: false,
  unknown: [],
}

const check = (overrides: Partial<Check> = {}): Check => ({
  id: 'k1',
  agentId: 'a1',
  note: 'new mail',
  script: "return { wake: false, remember: 'é\\n' }",
  everyMs: 300_000,
  nextAt: at(10),
  trust: 'known',
  askedBy: null,
  remembered: null,
  failures: 0,
  last: null,
  run: null,
  version: 1,
  createdAt: at(0),
  ...overrides,
})

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`expected a value, got ${JSON.stringify(result.failure)}`)
  return result.value
}

/** The storage of one person's agents, where those of others are in other databases (ADR 0082). */
const APART = 'sqlite, each person apart'

const look = (hat: 'cap' | 'beret' | 'tophat', revision: number): Look => ({
  revision,
  now: {
    ...FIRST.now,
    wears: { hat },
    changed: { by: { kind: 'agent', id: 'a1' }, at: at(4).toISOString() },
  },
  before: [FIRST.now],
  leaving: [],
})

const sheet = (title: string, revision: number, takenAt: string | null = null) => ({
  title,
  steps: [],
  revision,
  takenAt,
})

/** Runs the behavior `AgentStore` promises against every adapter of the port. */
export function agentStoreConformance(
  bare: ConformanceDatabases,
  logs: SyncLogs,
  remote: RemoteAgentsStorage = {},
): void {
  const databases = withCast(bare, AGENTS_CAST)
  type Changed = (stream: string) => Promise<void>
  const adapters: Record<string, (changed?: Changed) => Promise<Opened<AgentStore>>> = {
    postgres: async (changed) => {
      const { db, close } = await databases.postgres()
      const store = postgresAgentStore(db, logs.postgres, changed)
      return { value: store, log: logs.postgres(db), close }
    },
    sqlite: async (changed) => {
      const { db, close } = await databases.sqlite()
      const store = sqliteAgentStore(db, logs.sqlite, changed)
      return { value: store, log: logs.sqlite(db), close }
    },
    [APART]: async (changed) => {
      const { db, close } = await databases.sqlite()
      const store = sqliteAgentStore(db, logs.sqlite, changed, true)
      return { value: store, log: logs.sqlite(db), close }
    },
  }
  /** The adapters again, on a log that refuses every change once `broken` is set. */
  const failing = { broken: false }
  const refusing =
    <D>(logOn: SyncLogOn<D>): SyncLogOn<D> =>
    (db) => {
      const log = logOn(db)
      return {
        ...log,
        append: async (stream, changes) =>
          failing.broken
            ? fail({ _tag: 'StorageUnavailable' as const, cause: 'the log refuses' })
            : log.append(stream, changes),
      }
    }
  const onRefusingLog = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { value: postgresAgentStore(db, refusing(logs.postgres)), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { value: sqliteAgentStore(db, refusing(logs.sqlite)), close }
    },
  }
  for (const [name, open] of Object.entries(onRefusingLog))
    test(`agent store on ${name}: a conversation whose entry the index refuses leaves neither itself nor its first wake-up`, async () => {
      const { value: store, close } = await open()
      failing.broken = true
      expect((await store.createConversation(agent(), message('born', 'birth'))).ok).toBe(false)
      failing.broken = false
      expect(value(await store.conversation('a1'))).toBeNull()
      expect(value(await store.queued('a1'))).toEqual([])
      expect(value(await store.agentsWithQueue())).toEqual([])
      // Made again, it is whole, and what fires next waits behind its birth.
      value(await store.createConversation(agent(), message('born', 'birth')))
      const waits = timer()
      value(await store.setTimer(waits))
      expect(value(await store.fireTimer(waits, null, message('fired', 'f1'), at(31)))).toBe(true)
      expect(value(await store.queued('a1')).map((w) => w.key)).toEqual(['birth', 'f1'])
      await close()
    })

  for (const [name, open] of Object.entries(onRefusingLog))
    test(`agent store on ${name}: a timer whose entry the index refuses stays as it was, and wakes nobody`, async () => {
      const { value: store, close } = await open()
      const waits = timer({ everyMs: 3_600_000 })
      const cancelled = timer({ id: 't2' })
      value(await store.createConversation(agent()))
      value(await store.setTimer(waits))
      value(await store.setTimer(cancelled))
      value(await store.cancelTimer('a1', 't2', at(1), at(0)))
      failing.broken = true
      const changes = [
        await store.setTimer(timer({ id: 't3' })),
        await store.fireTimer(waits, at(90), message('fired', 'f1'), at(30)),
        await store.fireTimer(waits, null, message('fired', 'f2'), at(30)),
        await store.moveTimer(waits, { nextAt: at(60), movedFrom: at(30) }),
        await store.cancelTimer('a1', 't1', at(2), at(0)),
        await store.restoreTimer('a1', 't2', at(0)),
      ]
      failing.broken = false
      expect(changes.map(({ ok: done }) => done)).toEqual(changes.map(() => false))
      expect(value(await store.timersOf('a1'))).toEqual([waits])
      expect(value(await store.queued('a1'))).toEqual([])
      expect(value(await store.restoreTimer('a1', 't2', at(0)))).toEqual(cancelled)
      await close()
    })
  for (const [name, open] of Object.entries(onRefusingLog))
    test(`agent store on ${name}: a check whose entry the index refuses stays as it was, and wakes nobody`, async () => {
      const { value: store, close } = await open()
      value(await store.createConversation(agent()))
      value(await store.addCheck(check(), 10))
      value(await store.addCheck(check({ id: 'k2' }), 10))
      value(await store.cancelCheck('a1', 'k2', at(12)))
      failing.broken = true
      const changes = [
        await store.addCheck(check({ id: 'k3' }), 10),
        await store.moveCheck(check(), { nextAt: null }, { wake: message('woken'), at: at(12) }),
        await store.cancelCheck('a1', 'k1', at(12)),
        await store.cancelCheck('a1', 'k1', null),
        await store.restoreCheck('a1', 'k2', at(0), 10),
      ]
      failing.broken = false
      expect(changes.map(({ ok: done }) => done)).toEqual(changes.map(() => false))
      expect(value(await store.checksOf('a1'))).toEqual([check()])
      expect(value(await store.queued('a1'))).toEqual([])
      expect(value(await store.restoreCheck('a1', 'k2', at(0), 10))).toMatchObject({ id: 'k2' })
      await close()
    })
  for (const [name, open] of Object.entries(remote))
    adapters[name] = async (changed) => {
      const { store, log, close } = await open(changed, AGENTS_CAST)
      return { value: store, log, close }
    }

  for (const [name, open] of Object.entries(adapters)) {
    // Every remote storage is that of one person: a Durable Object (ADR 0031).
    const isApart = name === APART || name in remote
    describe(`AgentStore on ${name}`, () => {
      test('keeps conversations, channels and seats, and lists them by kind', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(agent({ id: 'a2', createdAt: at(1), madeBy: 'a1' })))
        value(await store.createConversation(aChannel()))
        value(await store.createConversation(seat))
        value(await store.createConversation(agent({ id: 'c1', agent: null, title: 'Tax' })))
        value(await store.createConversation(agent({ id: 'b1', owner: 'bob' })))
        expect(value(await store.conversation('a1'))).toEqual(agent())
        expect(value(await store.conversation('a2'))?.madeBy).toBe('a1')
        expect(value(await store.conversation('ch1'))).toEqual(aChannel())
        expect(value(await store.conversation('ch1:a1'))).toEqual(seat)
        expect(value(await store.conversation('c1'))).toEqual(
          agent({ id: 'c1', agent: null, title: 'Tax' }),
        )
        expect(value(await store.conversation('nobody'))).toBeNull()
        expect(value(await store.agentsOf('ada', 'agent')).map((a) => a.id)).toEqual(['a1', 'a2'])
        expect(value(await store.agentsOf('ada', 'channel')).map((a) => a.id)).toEqual(['ch1'])
        expect(value(await store.agentsOf('ada', 'seat')).map((a) => a.id)).toEqual(['ch1:a1'])
        const held = { from: 'a2', message: 'm1', text: 'Your turn.', to: ['a1'] }
        const before = aChannel().place
        const place = before?.kind === 'channel' ? { ...before, replies: 10, held } : null
        value(await store.updateConversation('ch1', { place, madeBy: null }))
        expect(value(await store.conversation('ch1'))).toEqual(aChannel({ place }))
        await close()
      })

      test('names the channels and the seats a stop or a failure cut short, whoever they are of', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(aChannel()))
        value(await store.createConversation(seat))
        expect(value(await store.cutShort())).toEqual([])
        const { place } = aChannel()
        const handing = [{ kind: 'welcome', id: 'a1', at: 0 }] as const
        if (place?.kind !== 'channel' || seat.place?.kind !== 'seat') throw new Error('no place')
        value(await store.updateConversation('ch1', { place: { ...place, handing } }))
        const owes = { ...seat.place, owes: at(1).toISOString() }
        value(await store.updateConversation('ch1:a1', { place: owes }))
        expect(value(await store.cutShort())).toEqual(['ch1', 'ch1:a1'])
        const leaving = { ...seat.place, leaving: { times: 1, at: at(2).toISOString() } }
        value(await store.updateConversation('ch1:a1', { place: leaving }))
        // What is in the trash hands nothing on.
        value(await store.trash('ch1', at(3)))
        expect(value(await store.cutShort())).toEqual(['ch1:a1'])
        await close()
      })

      test.if(isApart)(
        'keeps in a channel an agent that another database has, in its place among the others',
        async () => {
          const { value: store, log, close } = await open()
          value(await store.createConversation(agent()))
          value(await store.createConversation(agent({ id: 'a2' })))
          const place = {
            kind: 'channel',
            members: ['a1', 'far', 'a2'],
            between: false,
            replies: 0,
            held: null,
          } as const
          value(await store.createConversation(aChannel({ place })))
          expect(value(await store.conversation('ch1'))?.place).toEqual(place)
          expect(value(await store.channelsWith('a2')).map((c) => c.place)).toEqual([place])
          const entry = async () =>
            value(await log.snapshot(indexStream('ada'))).entries.find(
              ({ key }) => key === 'channel:ch1',
            )?.value
          expect(await entry()).toMatchObject({ members: ['a1', 'far', 'a2'] })
          const next = { ...place, members: ['a2', 'far'], replies: 1 }
          value(await store.updateConversation('ch1', { place: next }))
          expect(value(await store.conversation('ch1'))?.place).toEqual(next)
          expect(value(await store.channelsWith('a1'))).toEqual([])
          const alone = { ...next, members: ['a2'] }
          value(await store.updateConversation('ch1', { place: alone }))
          expect(value(await store.conversation('ch1'))?.place).toEqual(alone)
          await close()
        },
      )

      test('keeps how the person arranged their list, and gives it to the index', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(aChannel()))
        const arranged = { folder: 'Garden', favorite: true, hidden: true }
        expect(value(await store.updateConversation('a1', arranged))).toEqual(agent(arranged))
        value(await store.updateConversation('ch1', { favorite: true }))
        expect(value(await store.conversation('a1'))).toEqual(agent(arranged))
        const entries = value(await log.snapshot(indexStream('ada'))).entries
        expect(entries.find((e) => e.key === 'agent:a1')?.value).toMatchObject(arranged)
        expect(entries.find((e) => e.key === 'channel:ch1')?.value).toMatchObject({
          favorite: true,
        })
        value(
          await store.updateConversation('a1', { folder: null, favorite: false, hidden: false }),
        )
        const back = value(await log.snapshot(indexStream('ada'))).entries.find(
          (e) => e.key === 'agent:a1',
        )?.value
        // Nothing arranged is what an entry written before arranging says.
        expect(back).not.toHaveProperty('folder')
        expect(back).not.toHaveProperty('favorite')
        expect(back).not.toHaveProperty('hidden')
        await close()
      })

      test('writes a sheet only over the one it was made from, and gives it to the index', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        const shown = async () =>
          value(await log.snapshot(indexStream('ada'))).entries.find((e) => e.key === 'sheet:a1')
            ?.value
        expect(value(await store.writeSheet('a1', sheet('Move', 1), 0)).sheet).toEqual(
          sheet('Move', 1),
        )
        // Two changes from the same sheet: the second changes nothing.
        const both = await Promise.all([
          store.writeSheet('a1', sheet('One', 2), 1),
          store.writeSheet('a1', sheet('Two', 2), 1),
        ])
        expect(both.filter((it) => it.ok)).toHaveLength(1)
        expect(both.find((it) => !it.ok)).toMatchObject({ failure: { _tag: 'Stale' } })
        const { title } = value(await store.conversation('a1'))!.sheet!
        expect(await shown()).toEqual({ conversationId: 'a1', sheet: { title, steps: [] } })
        // The rest of the conversation changes without it.
        value(await store.updateConversation('a1', { title: 'Ada’s' }))
        expect(value(await store.conversation('a1'))!.sheet!.title).toBe(title)
        value(await store.trash('a1', at(5)))
        expect(await shown()).toBeUndefined()
        value(await store.trash('a1', null))
        expect(await shown()).toBeDefined()
        value(await store.writeSheet('a1', sheet(title, 3, at(6).toISOString()), 2))
        expect(await shown()).toBeUndefined()
        expect(await store.writeSheet('gone', sheet('x', 1), 0)).toMatchObject({
          failure: { _tag: 'UnknownConversation' },
        })
        await close()
      })

      test('writes a look only over the one it was made from, and gives it to the index', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        const shown = async () =>
          value(await log.snapshot(indexStream('ada'))).entries.find((e) => e.key === 'agent:a1')
            ?.value
        expect(await shown()).not.toHaveProperty('look')
        expect(value(await store.writeLook('a1', look('cap', 1), 0)).look).toEqual(look('cap', 1))
        expect(await shown()).toMatchObject({ look: { wears: { hat: 'cap' }, undoes: true } })
        // Two changes from the same look: the second changes nothing.
        const both = await Promise.all([
          store.writeLook('a1', look('beret', 2), 1),
          store.writeLook('a1', look('tophat', 2), 1),
        ])
        expect(both.filter((it) => it.ok)).toHaveLength(1)
        expect(both.find((it) => !it.ok)).toMatchObject({ failure: { _tag: 'Stale' } })
        // The rest of the conversation changes without it.
        const { look: kept } = value(await store.conversation('a1'))!
        value(await store.updateConversation('a1', { title: 'Ada’s' }))
        expect(value(await store.conversation('a1'))!.look).toEqual(kept)
        expect(await store.writeLook('gone', look('cap', 1), 0)).toMatchObject({
          failure: { _tag: 'UnknownConversation' },
        })
        await close()
      })

      test('keeps who is in a channel in the order they joined, whoever each one belongs to', async () => {
        const { value: store, close } = await open()
        for (const it of [agent(), agent({ id: 'a2' }), agent({ id: 'b1', owner: 'bob' })])
          value(await store.createConversation(it))
        const place = aChannel().place as Extract<Conversation['place'], { kind: 'channel' }>
        const made = aChannel({ place: { ...place, members: ['b1', 'a1'] } })
        expect(value(await store.createConversation(made))).toEqual(made)
        const other = aChannel({ id: 'ch2', createdAt: at(1) })
        value(await store.createConversation(other))
        const channels = async (id: string) =>
          value(await store.channelsWith(id)).map((it) => it.id)
        expect(value(await store.conversation('ch1'))).toEqual(made)
        expect(await channels('a1')).toEqual(['ch1', 'ch2'])
        expect(await channels('b1')).toEqual(['ch1'])
        const next = { ...place, members: ['b1', 'a2'], replies: 2 }
        const changed = value(await store.updateConversation('ch1', { place: next }))
        expect(changed.place).toEqual(next)
        expect(value(await store.agentsOf('ada', 'channel')).map((it) => it.place)).toEqual([
          next,
          other.place,
        ])
        expect(await channels('a1')).toEqual(['ch2'])
        // Another change leaves them, and nobody who is not there is ever named.
        value(await store.updateConversation('ch1', { title: 'Garden' }))
        const unknown = { ...next, members: ['b1', 'nobody'] }
        // Where each person is apart, only the common database knows who is nowhere.
        if (!isApart) {
          const named = await store.updateConversation('ch1', { place: unknown })
          expect(named.ok).toBe(false)
        }
        expect(value(await store.conversation('ch1'))?.place).toEqual(next)
        value(await store.erase(['b1']))
        expect(value(await store.conversation('ch1'))?.place).toEqual({
          ...next,
          members: ['a2'],
        })
        value(await store.erase(['ch1', 'ch2']))
        expect(await channels('a2')).toEqual([])
        await close()
      })

      test("keeps a Wicamarade's model and thinking level, and gives them to the index (ADR 0065)", async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent({ model: 'test/tools', reasoning: 'low' })))
        expect(value(await store.conversation('a1'))).toMatchObject({
          model: 'test/tools',
          reasoning: 'low',
        })
        const chosen = { model: 'openrouter/qwen/qwen4-35b-a3b', reasoning: 'high' } as const
        expect(value(await store.updateConversation('a1', chosen))).toEqual(agent(chosen))
        expect(value(await store.conversation('a1'))).toEqual(agent(chosen))
        const entry = async () =>
          value(await log.snapshot(indexStream('ada'))).entries.find((e) => e.key === 'agent:a1')
            ?.value
        expect(await entry()).toMatchObject(chosen)
        // A level left to the provider is what an entry written before ADR 0065 says.
        value(await store.updateConversation('a1', { reasoning: null }))
        expect(value(await store.conversation('a1'))?.reasoning).toBeNull()
        expect(await entry()).not.toHaveProperty('reasoning')
        await close()
      })

      test('changes the organization a conversation works for, and its index says so', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent({ agent: null })))
        const listed = async () =>
          value(await log.snapshot(indexStream('ada'))).entries.map((e) => e.value)
        for (const organizationId of ['acme', null]) {
          expect(
            value(await store.updateConversation('a1', { organizationId })).organizationId,
          ).toBe(organizationId)
          expect(value(await store.conversation('a1'))?.organizationId).toBe(organizationId)
          expect(await listed()).toEqual([expect.objectContaining({ organizationId })])
        }
        await close()
      })

      test("keeps a conversation's rewrites, and whether its tools changed", async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        const changed = value(await store.updateConversation('a1', { toolsChanged: true }))
        expect(changed).toEqual(agent({ toolsChanged: true }))
        value(await store.updateConversation('a1', { rewrites: 2, toolsChanged: false }))
        expect(value(await store.conversation('a1'))).toEqual(agent({ rewrites: 2 }))
        await close()
      })

      test('keeps the branch shown, the branches and the earlier conversations of a thread', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        const thread = {
          rewrites: 3,
          branch: 3,
          branches: [{ journal: 2, parent: 1, at: 4 }],
          earlier: [0],
        }
        expect(value(await store.updateConversation('a1', thread))).toEqual(agent(thread))
        expect(value(await store.conversation('a1'))).toEqual(agent(thread))
        // The person's clients read the thread from the index.
        const entry = value(await log.snapshot(indexStream('ada'))).entries[0]?.value
        expect(entry).toMatchObject({
          journal: 'a1~3',
          earlier: ['a1'],
          branches: [{ journal: 2, parent: 1, at: 4 }],
        })
        value(await store.updateConversation('a1', { branch: 2 }))
        expect(value(await store.conversation('a1'))).toEqual(agent({ ...thread, branch: 2 }))
        await close()
      })

      test('writes every conversation into the index stream by what it is, and where the journal of a seat is', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(aChannel()))
        value(await store.createConversation(seat))
        value(await store.createConversation(agent({ id: 'c1', agent: null, title: 'Tax' })))
        value(await store.updateConversation('a1', { title: 'Papers', webhookToken: 'secret' }))
        value(await store.updateConversation('c1', { title: 'Taxes', rewrites: 1, branch: 1 }))
        value(await store.updateConversation('ch1:a1', { rewrites: 1, branch: 1 }))
        const snapshot = value(await log.snapshot(indexStream('ada')))
        expect(snapshot.head).toBe(7)
        expect(snapshot.entries.map((e) => e.key)).toEqual([
          'agent:a1',
          'channel:ch1',
          'conversation:c1',
          'seat:ch1:a1',
        ])
        expect(snapshot.entries[3]?.value).toEqual({ id: 'ch1:a1', journal: 'ch1:a1~1' })
        expect(snapshot.entries[1]?.value).toEqual({
          id: 'ch1',
          title: 'Garden meeting',
          members: ['a1'],
          between: false,
          held: false,
          model: null,
          organizationId: null,
          stopped: false,
          journal: 'ch1',
          createdAt: at(0).toISOString(),
          deletedAt: null,
        })
        expect(snapshot.entries[0]?.value).toEqual({
          id: 'a1',
          kind: 'agent',
          name: 'Papers',
          model: null,
          organizationId: null,
          stopped: false,
          hasWebhook: true,
          journal: 'a1',
          createdAt: at(0).toISOString(),
          deletedAt: null,
        })
        expect(snapshot.entries[2]?.value).toEqual({
          id: 'c1',
          title: 'Taxes',
          model: null,
          organizationId: null,
          stopped: false,
          // The journal the interface shows follows the rewrites (ADR 0033).
          journal: 'c1~1',
          createdAt: at(0).toISOString(),

          deletedAt: null,
        })
        expect(JSON.stringify(snapshot.entries)).not.toContain('secret')
        await close()
      })

      test('wakes the readers of the index stream once they can read the change', async () => {
        // What a reader woken by `changed` finds at once, or `null` when it waited in vain.
        const found: (number | null)[] = []
        const holder: { log?: SyncLog } = {}
        const {
          value: store,
          log,
          close,
        } = await open(async (stream) => {
          const read = holder.log!.snapshot(stream).then((s) => value(s).head)
          const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 200))
          found.push(await Promise.race([read, late]))
        })
        holder.log = log
        value(await store.createConversation(agent()))
        value(await store.updateConversation('a1', { title: 'Papers' }))
        expect(found).toEqual([1, 2])
        await close()
      })

      test('changes a conversation, finds an agent by its webhook address, and refuses an unknown one', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        const changed = value(
          await store.updateConversation('a1', { stopped: true, webhookToken: 'tok', model: 'm' }),
        )
        expect(changed).toEqual(agent({ stopped: true, webhookToken: 'tok', model: 'm' }))
        expect(value(await store.agentByWebhook('tok'))?.id).toBe('a1')
        expect(value(await store.agentByWebhook('other'))).toBeNull()
        expect(await store.updateConversation('nobody', { title: 'x' })).toEqual({
          ok: false,
          failure: { _tag: 'UnknownConversation', conversationId: 'nobody' },
        })
        await close()
      })

      test("searches the person's conversations without agent by every word of their title", async () => {
        const { value: store, close } = await open()
        const without = (id: string, title: string, more: Partial<Conversation> = {}) =>
          store.createConversation(agent({ id, agent: null, title, ...more }))
        value(await without('t1', 'Tax form 2025'))
        value(await without('t2', 'tax refund', { createdAt: at(2) }))
        value(await without('t3', '100% done_x'))
        value(await store.createConversation(agent({ id: 'a9', title: 'Tax agent' })))
        value(await without('b1', 'tax', { owner: 'bob' }))
        const ids = async (query: string) =>
          value(await store.searchConversations('ada', query, 10)).map((t) => t.id)
        expect(await ids('TAX')).toEqual(['t2', 't1'])
        expect(await ids('tax form')).toEqual(['t1'])
        expect(await ids('%')).toEqual(['t3'])
        expect(await ids('e_x')).toEqual(['t3'])
        expect(await ids('nothing')).toEqual([])
        await close()
      })

      test('keeps a pinned memory, empty at first', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        expect(value(await store.memory('a1'))).toBe('')
        value(await store.setMemory('a1', 'The accountant is Zoé.'))
        expect(value(await store.memory('a1'))).toBe('The accountant is Zoé.')
        await close()
      })

      test('makes a conversation with its first wake-up, or not at all', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent(), message('born', 'birth')))
        expect(value(await store.queued('a1')).map((w) => w.input)).toEqual([message('born').input])
        expect(value(await store.agentsWithQueue())).toEqual(['a1'])
        // One already there keeps what it has, and gains no second wake-up.
        expect((await store.createConversation(agent(), message('again', 'other'))).ok).toBe(false)
        expect(value(await store.queued('a1'))).toHaveLength(1)
        await close()
      })

      test('queues wake-ups in order, once per key, and removes them', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(agent({ id: 'a2' })))
        const first = value(await store.enqueue('a1', message('one', 'k1'), at(1)))
        // A rewrite by the person (ADR 0033) waits in the queue with its message.
        const rewrite = { before: 'i3', from: 0 }
        const second = value(await store.enqueue('a1', { ...message('two'), rewrite }, at(2)))
        const again = value(await store.enqueue('a1', message('one again', 'k1'), at(3)))
        expect(first.seq).toBeLessThan(second.seq)
        expect(again).toEqual(first)
        expect(first).toEqual({
          ...message('one', 'k1'),
          seq: first.seq,
          agentId: 'a1',
          queuedAt: at(1),
        })
        value(await store.enqueue('a2', message('other'), at(1)))
        expect(value(await store.queued('a1')).map((w) => w.input)).toEqual([
          message('one').input,
          message('two').input,
        ])
        expect(value(await store.agentsWithQueue())).toEqual(['a1', 'a2'])
        value(await store.dequeue('a1', first.seq))
        value(await store.dequeue('a1', first.seq))
        expect(value(await store.queued('a1'))).toEqual([second])
        expect(second.rewrite).toEqual(rewrite)

        await close()
      })

      test('gives the claim on an agent to one holder until it expires or is released', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        expect(await store.claim('a1', 'p1', at(0), at(10))).toEqual({ ok: true, value: undefined })
        expect(await store.claim('a1', 'p2', at(5), at(15))).toEqual({
          ok: false,
          failure: { _tag: 'ClaimTaken', holder: 'p1' },
        })
        expect((await store.claim('a1', 'p1', at(5), at(15))).ok).toBe(true)
        value(await store.createConversation(agent({ id: 'a2' })))
        expect(value(await store.running(['a1', 'a2', 'gone'], at(14)))).toEqual(['a1'])
        expect(value(await store.running(['a1'], at(15)))).toEqual([])
        expect((await store.claim('a1', 'p2', at(15), at(25))).ok).toBe(true)
        value(await store.release('a1', 'p1'))
        expect((await store.claim('a1', 'p1', at(16), at(26))).ok).toBe(false)
        value(await store.release('a1', 'p2'))
        expect((await store.claim('a1', 'p1', at(16), at(26))).ok).toBe(true)
        await close()
      })

      test('reads a stop request once, and says who asked for it', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        expect(value(await store.takeStop('a1'))).toBeNull()
        expect(value(await store.stopAsked('a1'))).toBeNull()
        value(await store.requestStop('a1', { kind: 'person' }))
        expect(value(await store.stopAsked('a1'))).toEqual({ kind: 'person' })
        expect(value(await store.stopAsked('a1'))).toEqual({ kind: 'person' })
        expect(value(await store.takeStop('a1'))).toEqual({ kind: 'person' })
        expect(value(await store.takeStop('a1'))).toBeNull()
        value(await store.requestStop('a1', { kind: 'agent', agentId: 'boss' }))
        expect(value(await store.takeStop('a1'))).toEqual({ kind: 'agent', agentId: 'boss' })
        expect(value(await store.stopAsked('a1'))).toBeNull()
        await close()
      })

      test('keeps timers, finds the due ones, and fires each one once', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        expect(value(await store.nextTimerAt())).toBeNull()
        value(await store.setTimer(timer()))
        value(await store.setTimer(timer({ id: 't2', nextAt: at(10), everyMs: 3_600_000 })))
        value(await store.setTimer(timer({ note: 'check the mail again' })))
        expect(value(await store.timersOf('a1')).map((t) => [t.id, t.note])).toEqual([
          ['t2', 'check the mail'],
          ['t1', 'check the mail again'],
        ])
        expect(value(await store.nextTimerAt())).toEqual(at(10))
        expect(value(await store.dueTimers(at(20), 10)).map((t) => t.id)).toEqual(['t2'])
        const repeating = timer({ id: 't2', nextAt: at(10), everyMs: 3_600_000 })
        expect(
          value(await store.fireTimer(repeating, at(70), message('fired', 'f1'), at(20))),
        ).toBe(true)
        expect(
          value(await store.fireTimer(repeating, at(70), message('fired', 'f2'), at(20))),
        ).toBe(false)
        const once = timer({ note: 'check the mail again' })
        expect(value(await store.fireTimer(once, null, message('once'), at(31)))).toBe(true)
        expect(value(await store.timersOf('a1')).map((t) => [t.id, t.nextAt])).toEqual([
          ['t2', at(70)],
        ])
        expect(value(await store.queued('a1')).map((w) => w.key ?? null)).toEqual(['f1', null])
        expect(value(await store.cancelTimer('a1', 't2', at(40), at(0)))).toBe(true)
        expect(value(await store.cancelTimer('a1', 't2', at(41), at(0)))).toBe(false)
        await close()
      })

      test('finds what goes on for someone who asked an agent of someone else', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.setTimer(timer({ askedBy: 'bob' })))
        value(await store.setTimer(timer({ id: 'hers' })))
        value(await store.addCheck(check({ askedBy: 'bob' }), 10))
        value(await store.addCheck(check({ id: 'k2' }), 10))
        const asked = value(await store.askedBy('bob'))
        expect(asked.timers).toEqual([timer({ askedBy: 'bob' })])
        expect(asked.checks).toEqual([check({ askedBy: 'bob' })])
        value(await store.cancelTimer('a1', 't1', at(5), at(0)))
        value(await store.cancelCheck('a1', 'k1', at(5)))
        expect(value(await store.askedBy('bob'))).toEqual({ timers: [], checks: [] })
        await close()
      })

      test('leaves a cancelled timer out of everything, and puts it back as it was for a while', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        const repeating = timer({ setBy: 'person', nextAt: at(10), everyMs: 3_600_000 })
        value(await store.setTimer(repeating))
        value(await store.setTimer(timer({ id: 't2' })))
        value(await store.cancelTimer('a1', 't1', at(5), at(0)))
        expect(value(await store.timersOf('a1')).map((t) => t.id)).toEqual(['t2'])
        expect(value(await store.dueTimers(at(20), 10))).toEqual([])
        expect(value(await store.nextTimerAt())).toEqual(at(30))
        expect(value(await store.fireTimer(repeating, at(70), message('fired'), at(20)))).toBe(
          false,
        )
        expect(value(await store.moveTimer(repeating, { nextAt: at(50), movedFrom: at(10) }))).toBe(
          false,
        )
        expect(value(await store.queued('a1'))).toEqual([])
        // Too late, it is gone; in time, it is back with its words, its setter and its moment.
        expect(value(await store.restoreTimer('a1', 't1', at(6)))).toBeNull()
        expect(value(await store.restoreTimer('a1', 't1', at(5)))).toEqual(repeating)
        expect(value(await store.restoreTimer('a1', 't1', at(5)))).toBeNull()
        expect(value(await store.dueTimers(at(20), 10))).toEqual([repeating])
        // Those cancelled long ago are forgotten when another one is.
        value(await store.cancelTimer('a1', 't1', at(6), at(0)))
        value(await store.cancelTimer('a1', 't2', at(60), at(7)))
        expect(value(await store.restoreTimer('a1', 't1', at(0)))).toBeNull()
        expect(value(await store.restoreTimer('a1', 't2', at(7)))?.id).toBe('t2')
        await close()
      })

      test('moves a timer only while it waits for the moment its reader saw', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.setTimer(timer()))
        expect(value(await store.moveTimer(timer(), { nextAt: at(90), movedFrom: null }))).toBe(
          true,
        )
        expect(value(await store.moveTimer(timer(), { nextAt: at(120), movedFrom: null }))).toBe(
          false,
        )
        expect(value(await store.timersOf('a1'))).toEqual([timer({ nextAt: at(90) })])
        expect(value(await store.dueTimers(at(60), 10))).toEqual([])
        await close()
      })

      test('keeps where a moved time was until it fires, also while it is cancelled', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        const repeating = timer({ everyMs: 3_600_000 })
        const once = { ...repeating, nextAt: at(50), movedFrom: at(30) }
        const twice = { ...once, nextAt: at(70) }
        const shown = async () =>
          value(await log.snapshot(indexStream('ada'))).entries.find((e) => e.key === 'timer:a1/t1')
            ?.value
        value(await store.setTimer(repeating))
        expect(await shown()).not.toHaveProperty('movedFrom')
        expect(value(await store.moveTimer(repeating, once))).toBe(true)
        expect(await shown()).toMatchObject({
          nextAt: at(50).toISOString(),
          movedFrom: at(30).toISOString(),
        })
        // It is due where it moved, and no longer where it was.
        expect(value(await store.dueTimers(at(49), 10))).toEqual([])
        expect(value(await store.nextTimerAt())).toEqual(at(50))
        expect(value(await store.moveTimer(once, twice))).toBe(true)
        value(await store.cancelTimer('a1', 't1', at(5), at(0)))
        expect(value(await store.restoreTimer('a1', 't1', at(0)))).toEqual(twice)
        expect(value(await store.dueTimers(at(70), 10))).toEqual([twice])
        expect(value(await store.fireTimer(twice, at(90), message('fired', 'f1'), at(70)))).toBe(
          true,
        )
        expect(value(await store.timersOf('a1'))).toEqual([{ ...repeating, nextAt: at(90) }])
        expect(await shown()).not.toHaveProperty('movedFrom')
        // Set again under the same name, nothing of the move stays.
        value(await store.moveTimer({ ...repeating, nextAt: at(90) }, { ...once, nextAt: at(95) }))
        value(await store.setTimer(repeating))
        expect(value(await store.timersOf('a1'))).toEqual([repeating])
        await close()
      })

      test("keeps the timers that wait in the person's index, and wakes its readers", async () => {
        const woken: string[] = []
        const { value: store, log, close } = await open(async (stream) => void woken.push(stream))
        value(await store.createConversation(agent()))
        value(await store.createConversation(aChannel()))
        value(await store.createConversation(seat))
        const planned = async () =>
          Object.fromEntries(
            value(await log.snapshot(indexStream('ada')))
              .entries.filter(({ key }) => key.startsWith('timer:'))
              .map((e) => [e.key, e.value]),
          )
        /** What `change` leaves in the index, once it told its readers. */
        const after = async (change: Promise<{ ok: boolean }>) => {
          woken.length = 0
          expect((await change).ok).toBe(true)
          expect(woken).toContain(indexStream('ada'))
          return planned()
        }
        const shown = {
          id: 't1',
          agentId: 'a1',
          conversationId: 'a1',
          note: 'check the mail',
          nextAt: at(30).toISOString(),
          everyMs: 3_600_000,
        }
        const repeating = timer({ everyMs: 3_600_000 })
        expect(await after(store.setTimer(repeating))).toEqual({ 'timer:a1/t1': shown })
        expect(
          await after(store.fireTimer(repeating, at(90), message('fired', 'f1'), at(30))),
        ).toEqual({ 'timer:a1/t1': { ...shown, nextAt: at(90).toISOString() } })
        expect(await after(store.cancelTimer('a1', 't1', at(31), at(0)))).toEqual({})
        expect(await after(store.restoreTimer('a1', 't1', at(0)))).toEqual({
          'timer:a1/t1': { ...shown, nextAt: at(90).toISOString() },
        })
        const again = timer({ nextAt: at(90), everyMs: null })
        value(await store.setTimer(again))
        expect(await after(store.moveTimer(again, { nextAt: at(100), movedFrom: null }))).toEqual({
          'timer:a1/t1': { ...shown, nextAt: at(100).toISOString(), everyMs: null },
        })
        expect(
          await after(store.fireTimer({ ...again, nextAt: at(100) }, null, message('x'), at(100))),
        ).toEqual({})
        // What an agent planned in a channel is its own too, and says where it wakes.
        expect(await after(store.setTimer(timer({ agentId: 'ch1:a1' })))).toEqual({
          'timer:ch1:a1/t1': {
            ...shown,
            conversationId: 'ch1:a1',
            channelId: 'ch1',
            everyMs: null,
          },
        })
        // The deadline of a call is not something the agent planned.
        value(await store.setTimer(timer({ id: 'deadline' })))
        expect(Object.keys(await planned())).toEqual(['timer:ch1:a1/t1'])
        expect(await after(store.erase(['ch1:a1', 'a1']))).toEqual({})
        await close()
      })

      test('keeps the checks of each agent as they are, and changes one at the version seen only', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(agent({ id: 'a2', title: 'Other' })))
        value(await store.addCheck(check(), 10))
        expect(value(await store.addCheck(check({ note: 'added twice' }), 10))).toBe(false)
        const more = Array.from({ length: 5 }, (_, i) => check({ id: `more${i}` }))
        const added = await Promise.all(more.map((it) => store.addCheck(it, 3)))
        expect(added.filter((it) => value(it))).toHaveLength(2)
        for (const { id } of more) value(await store.cancelCheck('a1', id, null))
        value(await store.addCheck(check({ agentId: 'a2', trust: 'untrusted' }), 10))
        expect(value(await store.checksOf('a1'))).toEqual([check()])
        expect(value(await store.check('a2', 'k1'))?.trust).toBe('untrusted')
        expect(value(await store.check('a1', 'nothing'))).toBeNull()
        const run = { ...waitingRun, tries: 1, unknown: ['send'] }
        const waiting = value(await store.moveCheck(check(), { nextAt: null, run }))
        expect(waiting).toEqual(check({ nextAt: null, run, version: 2 }))
        const last = { at: at(12), answer: 'yes', text: 'New mail' } as const
        const change = { nextAt: at(15), run: null, last, remembered: '[1]', failures: 0 }
        const wake = { wake: message('woken', 'k1:r1'), at: at(12) }
        // Someone who saw it before the change neither changes it nor wakes anyone.
        expect(value(await store.moveCheck(check(), change, wake))).toBeNull()
        expect(value(await store.queued('a1'))).toEqual([])
        const moved = value(await store.moveCheck(waiting as Check, change, wake))
        expect(moved).toEqual(check({ ...change, version: 3 }))
        expect(value(await store.checksOf('a1'))).toEqual([moved as Check])
        expect(value(await store.queued('a1')).map((w) => w.key)).toEqual(['k1:r1'])
        expect(value(await store.cancelCheck('a1', 'k1', null))).toBe(true)
        expect(value(await store.cancelCheck('a1', 'k1', null))).toBe(false)
        expect(value(await store.moveCheck(moved as Check, { failures: 1 }))).toBeNull()
        expect(value(await store.checksOf('a2'))).toHaveLength(1)
        await close()
      })

      test('puts a check back for a while after it was ended, with the calls its run had made', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        const waits = check({ nextAt: null, run: waitingRun, remembered: '[1]' })
        value(await store.addCheck(waits, 2))
        value(await store.addCheck(check({ id: 'k2', nextAt: null }), 2))
        for (const id of ['k1', 'k2']) {
          expect(value(await store.cancelCheck('a1', id, at(20)))).toBe(true)
          expect(value(await store.cancelCheck('a1', id, at(21)))).toBe(false)
        }
        // Meanwhile it is nowhere, runs no more, and leaves its place to another.
        expect(value(await store.check('a1', 'k1'))).toBeNull()
        expect(value(await store.checksOf('a1'))).toEqual([])
        expect(value(await store.dueChecks(at(90), 10))).toEqual([])
        expect(value(await store.nextCheckAt())).toBeNull()
        expect(value(await store.moveCheck(waits, { failures: 1 }))).toBeNull()
        value(await store.addCheck(check({ id: 'k3', nextAt: at(99) }), 1))
        expect(value(await store.restoreCheck('a1', 'k1', at(21), 1))).toBeNull()
        // Its agent has enough others: it waits, and is put back once there is room.
        expect(value(await store.restoreCheck('a1', 'k1', at(20), 1))).toBe('full')
        expect(value(await store.checksOf('a1')).map(({ id }) => id)).toEqual(['k3'])
        // It goes on from the calls it made, and is due at once.
        const run = { ...waitingRun, state: 'held', stops: 1 } as const
        const back = check({ nextAt: at(20), run, remembered: '[1]', version: 2 })
        expect(value(await store.restoreCheck('a1', 'k1', at(20), 9))).toEqual(back)
        expect(value(await store.restoreCheck('a1', 'k1', at(20), 9))).toBeNull()
        expect(value(await store.dueChecks(at(20), 10))).toEqual([back])
        // Whoever ran it before the stop changes nothing more.
        expect(value(await store.moveCheck(waits, { failures: 1 }))).toBeNull()
        // Each stop counts, so that a run put back twice is not taken for the one of before.
        value(await store.cancelCheck('a1', 'k1', at(22)))
        expect(value(await store.restoreCheck('a1', 'k1', at(20), 9))).toEqual({
          ...back,
          nextAt: at(22),
          run: { ...run, stops: 2 },
          version: 3,
        })
        // One that had stopped by itself is put back as it was.
        expect(value(await store.restoreCheck('a1', 'k2', at(0), 9))).toMatchObject({
          nextAt: null,
          run: null,
        })
        await close()
      })

      test('names the ended checks it still keeps, and erases those ended long before', async () => {
        const { value: store, close } = await open()
        for (const id of ['a1', 'a2'])
          value(await store.createConversation(agent({ id, title: id })))
        for (const id of ['k1', 'k2', 'k3', 'k4']) value(await store.addCheck(check({ id }), 9))
        value(await store.addCheck(check({ agentId: 'a2' }), 9))
        value(await store.cancelCheck('a1', 'k1', at(20)))
        value(await store.cancelCheck('a1', 'k2', at(40)))
        value(await store.cancelCheck('a1', 'k3', null))
        value(await store.cancelCheck('a2', 'k1', at(20)))
        const ended = async (of: Parameters<typeof store.endedChecks>[0]) =>
          value(await store.endedChecks(of))
            .map(({ agentId, id }) => `${agentId}/${id}`)
            .toSorted()
        expect(await ended({ agentId: 'a1' })).toEqual(['a1/k1', 'a1/k2'])
        expect(await ended({ before: at(40) })).toEqual(['a1/k1', 'a2/k1'])
        value(await store.eraseEndedChecks(at(40)))
        expect(await ended({ before: at(90) })).toEqual(['a1/k2'])
        expect(value(await store.restoreCheck('a1', 'k1', at(0), 9))).toBeNull()
        expect(value(await store.restoreCheck('a1', 'k3', at(0), 9))).toBeNull()
        expect(value(await store.checksOf('a1')).map(({ id }) => id)).toEqual(['k4'])
        await close()
      })

      test("keeps the checks in the person's index, which changes only when what they wait for does", async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(aChannel()))
        value(await store.createConversation(seat))
        const index = async () => value(await log.snapshot(indexStream('ada')))
        const listed = async () =>
          Object.fromEntries(
            (await index()).entries
              .filter(({ key }) => key.startsWith('check:'))
              .map((e) => [e.key, e.value]),
          )
        const entry = {
          id: 'k1',
          agentId: 'a1',
          conversationId: 'a1',
          note: 'new mail',
          everyMs: 300_000,
          state: 'watching',
        }
        value(await store.addCheck(check(), 10))
        expect(await listed()).toEqual({ 'check:a1/k1': entry })
        const { head } = await index()
        const run = { ...waitingRun, state: 'running', sealed: null, asks: [] } as const
        let now = check()
        const move = async (change: CheckChange) => {
          now = value(await store.moveCheck(now, change)) as Check
        }
        const last = { at: at(11), answer: 'no', text: null } as const
        // A run and its answer write nothing there, however many come.
        for (let i = 0; i < 3; i++) {
          await move({ nextAt: at(15), run })
          await move({ nextAt: at(20), run: null, last })
        }
        expect((await index()).head).toBe(head)
        await move({ nextAt: null, run: { ...run, state: 'waiting', asks: ['r1:0'] } })
        expect(await listed()).toEqual({ 'check:a1/k1': { ...entry, state: 'waiting' } })
        await move({ nextAt: null, run: null, failures: 3 })
        expect(await listed()).toEqual({ 'check:a1/k1': { ...entry, state: 'stopped' } })
        value(await store.cancelCheck('a1', 'k1', at(30)))
        expect(await listed()).toEqual({})
        value(await store.restoreCheck('a1', 'k1', at(0), 10))
        expect(await listed()).toEqual({ 'check:a1/k1': { ...entry, state: 'stopped' } })
        // One an agent set from its seat in a channel says where.
        value(await store.addCheck(check({ agentId: 'ch1:a1' }), 10))
        expect((await listed())['check:ch1:a1/k1']).toEqual({
          ...entry,
          conversationId: 'ch1:a1',
          channelId: 'ch1',
        })
        value(await store.erase(['ch1:a1', 'a1']))
        expect(await listed()).toEqual({})
        await close()
      })

      test('finds the due checks, but for those of an agent stopped, in the trash or asked to wait', async () => {
        const { value: store, close } = await open()
        for (const id of ['a1', 'a2', 'a3', 'a4'])
          value(await store.createConversation(agent({ id, title: id })))
        value(await store.addCheck(check({ nextAt: at(12) }), 10))
        value(await store.addCheck(check({ id: 'k2', nextAt: null }), 10))
        value(await store.addCheck(check({ agentId: 'a2', nextAt: at(8) }), 10))
        value(await store.addCheck(check({ agentId: 'a3', nextAt: at(9) }), 10))
        value(await store.addCheck(check({ agentId: 'a4', nextAt: at(40) }), 10))
        const due = async (waiting?: readonly string[]) =>
          value(await store.dueChecks(at(20), 10, waiting)).map((it) => `${it.agentId}/${it.id}`)
        expect(await due()).toEqual(['a2/k1', 'a3/k1', 'a1/k1'])
        expect(value(await store.dueChecks(at(20), 1)).map((it) => it.agentId)).toEqual(['a2'])
        value(await store.updateConversation('a2', { stopped: true }))
        value(await store.trash('a3', at(5)))
        expect(await due()).toEqual(['a1/k1'])
        expect(value(await store.nextCheckAt())).toEqual(at(12))
        expect(await due(['a1'])).toEqual([])
        expect(value(await store.nextCheckAt(['a1']))).toEqual(at(40))
        expect(value(await store.nextCheckAt(['a1', 'a4']))).toBeNull()
        value(await store.updateConversation('a2', { stopped: false }))
        value(await store.trash('a3', null))
        expect(await due()).toEqual(['a2/k1', 'a3/k1', 'a1/k1'])
        await close()
      })

      test("keeps each person's notification settings apart", async () => {
        const { value: store, close } = await open()
        expect(value(await store.notificationSettings('ada'))).toEqual({
          targets: [],
          quietHours: null,
        })
        const settings = {
          targets: [{ channel: 'email', address: 'ada@example.org', minimum: 'normal' } as const],
          quietHours: { from: 1320, to: 420, timeZone: 'Europe/Paris', passes: 'high' } as const,
          confirmationsSent: [
            { address: 'ada@example.org', tokenHash: 'hash', sentAt: '2026-03-02T09:00:00.000Z' },
          ],
          testedAt: '2026-03-02T09:00:00.000Z',
        }
        value(await store.setNotificationSettings('ada', settings))
        expect(value(await store.notificationSettings('ada'))).toEqual(settings)
        await close()
      })

      test('holds notifications until their time, and keeps those sent until they are released', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        const held = { ...notification, id: 'n1', until: at(30), sentAt: null }
        const other = { ...held, id: 'n2', personId: 'bob', until: at(50) }
        expect(value(await store.nextNotificationAt())).toBeNull()
        value(await store.holdNotification(held))
        value(await store.holdNotification(other))
        // The same thing told again, such as at each try of a turn that fails, notifies once.
        value(await store.holdNotification({ ...held, title: 'Again', until: at(10) }))
        expect(value(await store.nextNotificationAt())).toEqual(at(30))
        expect(value(await store.dueNotifications(at(29)))).toEqual([])
        expect(value(await store.dueNotifications(at(30)))).toEqual([held])
        value(await store.postponeNotification('n1', at(40)))
        expect(value(await store.dueNotifications(at(39)))).toEqual([])
        expect(value(await store.sentNotifications('ada'))).toEqual([])
        expect(value(await store.takeNotification('n1', at(41)))).toBe(true)
        expect(value(await store.dueNotifications(at(45)))).toEqual([])
        expect(value(await store.nextNotificationAt())).toEqual(at(50))
        const sent = { ...held, until: at(40), sentAt: at(41) }
        value(await store.holdNotification(held))
        expect(value(await store.sentNotifications('ada'))).toEqual([sent])
        expect(value(await store.sentNotifications('bob'))).toEqual([])
        expect(value(await store.releaseNotification('n1'))).toBe(true)
        expect(value(await store.releaseNotification('n1'))).toBe(false)
        expect(value(await store.sentNotifications('ada'))).toEqual([])
        expect(value(await store.takeNotification('n1', at(60)))).toBe(false)
        await close()
      })

      test('lets one process alone send a notification, however many try at once', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(
          await store.holdNotification({ ...notification, id: 'n1', until: at(1), sentAt: null }),
        )
        const taken = await Promise.all(
          Array.from({ length: 5 }, () => store.takeNotification('n1', at(2))),
        )
        expect(taken.map(value).filter(Boolean)).toHaveLength(1)
        await close()
      })

      test('keeps the vectors of the items it was given', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        const kept = async (source: string) =>
          [...value(await store.embeddings('a1', source))].toSorted()
        expect(await kept('m1')).toEqual([])
        value(await store.putEmbeddings('a1', 'm1', new Map([['i1', [0.5, -1]]])))
        value(await store.putEmbeddings('a1', 'm1', new Map([['i2', [1, 0]]])))
        expect(await kept('m1')).toEqual([
          ['i1', [0.5, -1]],
          ['i2', [1, 0]],
        ])
        // Another model's vectors are never mixed with them, and take their place.
        expect(await kept('m2')).toEqual([])
        value(await store.putEmbeddings('a1', 'm2', new Map([['i1', [3]]])))
        expect(await kept('m2')).toEqual([['i1', [3]]])
        expect(await kept('m1')).toEqual([['i2', [1, 0]]])
        await close()
      })

      test('puts a conversation in the trash, where it keeps its date, and takes it out', async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(agent({ id: 'a2', madeBy: 'a1' })))
        value(await store.createConversation(agent({ id: 'a3' })))
        expect(value(await store.trash('a2', at(5))).deletedAt).toEqual(at(5))
        expect(value(await store.trash('a1', at(10))).deletedAt).toEqual(at(10))
        // One already in the trash keeps its date.
        expect(value(await store.trash('a2', at(12))).deletedAt).toEqual(at(5))
        const dates = async () =>
          Object.fromEntries(
            await Promise.all(
              ['a1', 'a2', 'a3'].map(async (id) => [
                id,
                value(await store.conversation(id))?.deletedAt ?? null,
              ]),
            ),
          )
        expect(await dates()).toEqual({ a1: at(10), a2: at(5), a3: null })
        const entry = value(await log.snapshot(indexStream('ada'))).entries.find(
          (e) => e.key === 'agent:a1',
        )
        expect(entry?.value).toMatchObject({ deletedAt: at(10).toISOString() })
        expect(value(await store.firstTrashedAt())).toEqual(at(5))
        expect(value(await store.trashedBefore(at(10), 10)).map((c) => c.id)).toEqual(['a2', 'a1'])
        expect(value(await store.trashedBefore(at(9), 10)).map((c) => c.id)).toEqual(['a2'])
        // An agent made by another goes and comes back on its own.
        expect(value(await store.trash('a1', null)).deletedAt).toBeNull()
        expect(await dates()).toEqual({ a1: null, a2: at(5), a3: null })
        const unknown = await store.trash('nobody', at(1))
        expect(unknown.ok ? undefined : unknown.failure._tag).toBe('UnknownConversation')
        await close()
      })

      test('lets the timers of a conversation in the trash wait, and leaves it out of a search', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(agent({ id: 'c1', agent: null, title: 'Tax' })))
        value(await store.setTimer(timer({ nextAt: at(10) })))
        value(await store.trash('a1', at(5)))
        value(await store.trash('c1', at(5)))
        expect(value(await store.dueTimers(at(20), 10))).toEqual([])
        expect(value(await store.nextTimerAt())).toBeNull()
        expect(value(await store.searchConversations('ada', 'tax', 10))).toEqual([])
        value(await store.trash('a1', null))
        expect(value(await store.dueTimers(at(20), 10)).map((t) => t.id)).toEqual(['t1'])
        await close()
      })

      test('leaves out the timers of the agents asked to wait, however many, and keeps them', async () => {
        const { value: store, close } = await open()
        value(await store.createConversation(agent()))
        value(await store.createConversation(agent({ id: 'a2', title: 'Other' })))
        value(await store.setTimer(timer({ nextAt: at(10) })))
        value(await store.setTimer(timer({ id: 't2', agentId: 'a2', nextAt: at(20) })))
        const dueIds = async (waiting?: readonly string[]) =>
          value(await store.dueTimers(at(30), 10, waiting)).map((t) => `${t.agentId}/${t.id}`)
        expect(await dueIds()).toEqual(['a1/t1', 'a2/t2'])
        expect(await dueIds([])).toEqual(['a1/t1', 'a2/t2'])
        expect(await dueIds(['a1'])).toEqual(['a2/t2'])
        expect(await dueIds(['a1', 'a2'])).toEqual([])
        expect(value(await store.nextTimerAt(['a1']))).toEqual(at(20))
        expect(value(await store.nextTimerAt(['a1', 'a2']))).toBeNull()
        // A long list does not stop the search, and what waited is still there, unchanged.
        const many = [...Array.from({ length: 300 }, (_, i) => `nobody-${i}`), 'a2']
        expect(await dueIds(many)).toEqual(['a1/t1'])
        expect(value(await store.timersOf('a1')).map((t) => [t.id, t.nextAt])).toEqual([
          ['t1', at(10)],
        ])
        await close()
      })

      test("erases conversations with everything they hold, and the person's settings apart", async () => {
        const { value: store, log, close } = await open()
        value(await store.createConversation(agent({ webhookToken: 'hook' })))
        value(await store.createConversation(aChannel()))
        value(await store.createConversation(seat))
        value(await store.createConversation(agent({ id: 'a2' })))
        value(await store.setMemory('a1', 'remember'))
        value(await store.enqueue('a1', message('hello'), at(1)))
        value(await store.setTimer(timer()))
        value(await store.addCheck(check(), 10))
        value(await store.putEmbeddings('a1', 'small', new Map([['i1', [1]]])))
        value(
          await store.holdNotification({
            ...notification,
            id: 'n1',
            until: at(30),
            sentAt: null,
          }),
        )
        value(await store.erase(['a1', 'ch1', 'ch1:a1', 'nobody']))
        expect(value(await store.conversation('a1'))).toBeNull()
        expect(value(await store.conversation('ch1'))).toBeNull()
        expect(value(await store.conversation('ch1:a1'))).toBeNull()
        expect(value(await store.agentByWebhook('hook'))).toBeNull()
        expect(value(await store.queued('a1'))).toEqual([])
        expect(value(await store.timersOf('a1'))).toEqual([])
        expect(value(await store.checksOf('a1'))).toEqual([])
        expect(value(await store.embeddings('a1', 'm1')).size).toBe(0)
        expect(value(await store.dueNotifications(at(40)))).toEqual([])
        expect(value(await store.agentsWithQueue())).toEqual([])
        expect(value(await log.snapshot(indexStream('ada'))).entries.map((e) => e.key)).toEqual([
          'agent:a2',
        ])
        value(await store.forgetPerson('ada'))
        expect(value(await store.conversation('a2'))).not.toBeNull()
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { value: store, close } = await open()
        await close()
        const result = await store.conversation('a1')
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}

/**
 * Runs the SDK's journal conformance suite, and what Wica adds to it, against every journal
 * adapter: each item is an entry of the conversation's sync stream.
 */
export function journalAdapterConformance(
  bare: ConformanceDatabases,
  logs: SyncLogs,
  remote: RemoteAgentsStorage = {},
): void {
  const databases = withCast(bare)
  const closers: (() => Promise<void>)[] = []
  afterAll(async () => {
    for (const close of closers) await close()
  })
  const adapters: Record<string, () => Promise<{ journal: PromiseJournal; log: SyncLog }>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      closers.push(close)
      return { journal: postgresJournal(db, logs.postgres), log: logs.postgres(db) }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      closers.push(close)
      return { journal: sqliteJournal(db, logs.sqlite), log: logs.sqlite(db) }
    },
  }
  for (const [name, open] of Object.entries(remote))
    adapters[name] = async () => {
      const { journal, log, close } = await open(undefined, CAST)
      closers.push(close)
      return { journal, log }
    }
  for (const [name, open] of Object.entries(adapters)) {
    runSuite(
      journalConformance(name, async () => journalFromPromise((await open()).journal)),
      { describe, test },
    )

    describe(`journal on the sync log, ${name}`, () => {
      test("writes each item as an entry of the conversation's stream, keyed by its identifier", async () => {
        const { journal, log } = await open()
        await journal.append('c1', null, [interrupted('x2'), interrupted('x1')])
        await journal.append('c1', 'x1', [interrupted('x0')])
        const snapshot = value(await log.snapshot('conversation:c1'))
        expect(snapshot.entries).toEqual([
          { key: 'x0', value: { seq: 3, item: interrupted('x0') } },
          { key: 'x1', value: { seq: 2, item: interrupted('x1') } },
          { key: 'x2', value: { seq: 1, item: interrupted('x2') } },
        ])
        expect((await journal.read('c1')).map((i) => i.id)).toEqual(['x2', 'x1', 'x0'])
      })
    })
  }
}

const interrupted = (id: string) => ({ id, at: at(0).toISOString(), kind: 'interrupted' as const })

type Sent = { url: string; init: RequestInit }

/** A fetch that answers every request with `status` and keeps what it was sent. */
function fakeFetch(status: number): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = []
  const fetchFake = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), init: init ?? {} })
    return new Response(null, { status })
  }) as typeof fetch
  return { fetch: fetchFake, sent }
}

const notification: Notification = {
  personId: 'ada',
  agentId: 'a1',
  title: 'Taxes',
  text: 'The form is ready.',
  urgency: 'high',
  about: { kind: 'question', journal: 'a1', places: [3], callIds: ['c1'] },
  who: { id: 'a1', name: 'Taxes' },
  path: '/ada/a1?at=i3',
}
const named = { ...notification, id: 'n1' }

type ChannelCase = {
  readonly target: ChannelTarget
  /** The channel over a transport that answers with `status`, or that throws when `status` is 0. */
  readonly make: (status: number) => Promise<NotificationChannel>
  /** Whether the channel can tell that the address no longer exists. */
  readonly tellsGone: boolean
}

/** Runs the behavior `NotificationChannel` promises against every adapter, over fake transports. */
export function notificationChannelConformance(vapid: {
  readonly publicKey: string
  readonly privateKey: string
  readonly receiver: { readonly p256dh: string; readonly auth: string }
}): void {
  const cases: Record<string, ChannelCase> = {
    'web-push': {
      target: {
        channel: 'web-push',
        endpoint: 'https://push.example.org/send/abc',
        keys: vapid.receiver,
        minimum: 'low',
        name: 'Firefox on Android',
        off: false,
        addedAt: at(0).toISOString(),
      },
      make: async (status) =>
        webPushChannel({
          keys: async () => ({ ok: true, value: vapid }),
          subject: 'mailto:wica@example.org',
          now: () => at(0),
          fetch: status === 0 ? failingFetch : fakeFetch(status).fetch,
        }),
      tellsGone: true,
    },
    computer: {
      target: {
        channel: 'computer',
        endpoint: 'laptop',
        minimum: 'low',
        name: 'laptop',
        off: false,
        addedAt: at(0).toISOString(),
      },
      async make(status) {
        const links: Pick<MachineLinks, 'call'> = {
          call: async () =>
            status === 0
              ? fail({ _tag: 'ConnectionLost', cause: 'the computer is off' })
              : ok({ content: [], isError: status >= 400 }),
        }
        const machine = { id: 'laptop', owner: 'ada' } as Machine
        return computerChannel({
          links,
          // The computer is gone once the person removed it from their machines.
          machines: {
            machine: async () => ok(status === 404 || status === 410 ? null : machine),
          },
        })
      },
      tellsGone: true,
    },
    ntfy: {
      target: { channel: 'ntfy', server: 'https://ntfy.example.org', topic: 'ada', minimum: 'low' },
      make: async (status) =>
        ntfyChannel({ fetch: status === 0 ? failingFetch : fakeFetch(status).fetch }),
      tellsGone: true,
    },
    email: {
      target: { channel: 'email', address: 'ada@example.org', minimum: 'low' },
      make: async (status) =>
        emailChannel({
          sender: {
            send: async () =>
              status === 0 || status >= 400
                ? { ok: false, failure: { _tag: 'EmailUnavailable', cause: status } }
                : { ok: true, value: undefined },
            check: async () => ({ ok: true, value: undefined }),
          },
        }),
      tellsGone: false,
    },
  }
  for (const [name, c] of Object.entries(cases)) {
    describe(`NotificationChannel ${name}`, () => {
      test('names its channel and sends a notification its transport accepts', async () => {
        const channel = await c.make(201)
        expect(channel.channel).toBe(c.target.channel)
        expect(await channel.send(c.target, named, ['n1'])).toEqual({
          ok: true,
          value: undefined,
        })
      })

      test('takes back nothing where it cannot, and fails as a notification does where it can', async () => {
        const waiting = ['n1']
        const back = async (status: number) => (await c.make(status)).takeBack?.(c.target, waiting)
        const taken = await back(201)
        if (taken === undefined) return
        expect(taken).toEqual({ ok: true, value: true })
        expect(await back(500)).toMatchObject({ failure: { _tag: 'ChannelUnavailable' } })
        expect(await back(410)).toMatchObject({ failure: { _tag: 'TargetGone' } })
      })

      test('fails with ChannelUnavailable when its transport fails', async () => {
        for (const status of [0, 500]) {
          const result = await (await c.make(status)).send(c.target, named, ['n1'])
          expect(result.ok ? undefined : result.failure._tag).toBe('ChannelUnavailable')
        }
      })

      if (c.tellsGone) {
        test('fails with TargetGone when the address no longer exists', async () => {
          for (const status of [404, 410]) {
            const result = await (await c.make(status)).send(c.target, named, ['n1'])
            expect(result).toEqual({
              ok: false,
              failure: { _tag: 'TargetGone', channel: c.target.channel },
            })
          }
        })
      }
    })
  }
}

const failingFetch = (async () => {
  throw new TypeError('network down')
}) as unknown as typeof fetch

/**
 * An endpoint of the OpenAI embeddings API that gives each text a vector of its own, from its
 * characters, and answers its items out of order, as the API may.
 */
const vectorOf = (text: string) => [text.length, text.charCodeAt(0) || 0, 1]
const openAiEndpoint = (async (_url: string, init: RequestInit) => {
  const { input } = JSON.parse(String(init.body)) as { input: string[] }
  return Response.json({
    data: input.map((text, index) => ({ index, embedding: vectorOf(text) })).toReversed(),
  })
}) as unknown as typeof fetch

/** Runs the behavior `Embeddings` promises against every adapter of the port. */
export function embeddingsConformance(): void {
  const adapters: Record<string, { working: () => Embeddings; unreachable: () => Embeddings }> = {
    'openai-compatible': {
      working: () =>
        openAiEmbeddings({ baseUrl: 'https://e.example', model: 'm', fetch: openAiEndpoint }),
      unreachable: () =>
        openAiEmbeddings({
          baseUrl: 'https://e.example',
          model: 'm',
          fetch: (async () => new Response(null, { status: 503 })) as unknown as typeof fetch,
        }),
    },
  }
  for (const [name, adapter] of Object.entries(adapters)) {
    describe(`Embeddings on ${name}`, () => {
      test('gives one vector per text, in the order of the texts, all of one length', async () => {
        const embeddings = adapter.working()
        const vectors = value(await embeddings.embed(['a', 'bb', 'a'])).vectors
        expect(vectors).toHaveLength(3)
        expect(new Set(vectors.map((v) => v.length)).size).toBe(1)
        expect(vectors[0]).toEqual(vectors[2]!)
        expect(vectors[0]).not.toEqual(vectors[1]!)
        const alone = value(await embeddings.embed(['bb'])).vectors
        expect(alone).toEqual([vectors[1]!])
      })

      test('fails as unavailable when it cannot embed', async () => {
        expect(await adapter.unreachable().embed(['a'])).toMatchObject({
          ok: false,
          failure: { _tag: 'EmbeddingsUnavailable' },
        })
      })
    })
  }
}
