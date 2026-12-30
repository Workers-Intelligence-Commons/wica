import { Effect, Stream } from 'effect'
import type { Item, PromiseJournal, ToolsPort } from '@workers-intelligence-commons/harness'
import { type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import { createAgents } from '../../src/agents/agents.ts'
import { sqliteSeenStore } from '../../src/seen/adapters/sqlite/store.ts'
import { fixedRolesAuthorization } from '../../src/authz/adapters/fixed-roles/authorization.ts'
import type { Authorization } from '../../src/authz/port.ts'
import { sqliteJournal } from '../../src/agents/adapters/sqlite/journal.ts'
import { sqliteAgentStore } from '../../src/agents/adapters/sqlite/store.ts'
import {
  type AgentStore,
  currentJournal,
  type Notification,
  type NotificationChannel,
} from '../../src/agents/port.ts'
import { GRACE_MS } from '../../src/agents/notifier.ts'
import type { LiveText } from '../../src/agents/runner.ts'
import type { Files } from '../../src/files/port.ts'
import { fail, ok } from '../../src/result.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { knowing } from '../../src/known-rows.ts'
import { peopled } from '../storage.ts'
import { grantStore } from '../../src/grants/adapters/store.ts'
import { withGrants } from '../../src/grants/given.ts'
import { permissionStore } from '../../src/permissions/adapters/store.ts'
import { deciding } from '../../src/permissions/deciding.ts'

/** A channel that keeps what it was given, on the person's email target. */
export function recordingChannel(): NotificationChannel & { readonly sent: Notification[] } {
  const sent: Notification[] = []
  return {
    channel: 'email',
    sent,
    send: async (_t, n) => {
      sent.push(n)
      return ok(undefined)
    },
  }
}

export type Clock = { now: Date; advance: (ms: number) => void }

/**
 * The agents module on SQLite, with a scripted model, a clock the test moves, and the background
 * work kept so `settle` waits for it.
 */
export async function agentsFixture(options: {
  readonly script: Script
  /** Answers in place of the script, for a model that waits between the pieces of its response. */
  readonly model?: ReturnType<typeof scriptedModel>
  /** How often, in milliseconds, a turn looks for a stop that another process stored. */
  readonly stopWatchMs?: number
  readonly toolSources?: () => readonly ToolsPort[]
  readonly wakeLimit?: number
  /** The organizations each person is a member of. */
  readonly memberships?: Readonly<Record<string, readonly string[]>>
  /** Wraps the journal, for instance to make it fail. */
  readonly journal?: (journal: PromiseJournal) => PromiseJournal
  /** The files kept with the conversations, over the fixture's database and clock. */
  readonly files?: (db: Parameters<typeof sqliteAgentStore>[0], now: () => Date) => Files
  /** Decides instead of the fixed roles over `memberships`. */
  readonly authorization?: Authorization
  /** How long the model takes before each event of its responses, on the clock. */
  readonly modelMs?: number
  /** Where the notifications go, in place of the recording channel. */
  readonly channels?: readonly NotificationChannel[]
  /** Receives the text that streams while the model writes. */
  readonly live?: LiveText
  /** Wraps the store the agents use, for instance to make one operation fail. */
  readonly store?: (store: AgentStore) => AgentStore
}) {
  const { db, close } = await peopled.sqlite()
  await knowing(db, { organizations: Object.values(options.memberships ?? {}).flat() })
  const permissions = permissionStore(db)
  const store = withGrants(sqliteAgentStore(db, sqliteSyncLog), grantStore(db))
  const used = options.store ? options.store(store) : store
  const journal = sqliteJournal(db, sqliteSyncLog)
  const model = options.model ?? scriptedModel(options.script)
  const channel = recordingChannel()
  const clock: Clock = {
    now: new Date('2026-12-05T10:00:00.000Z'),
    advance(ms) {
      clock.now = new Date(clock.now.getTime() + ms)
    },
  }
  const files = options.files?.(db, () => clock.now)
  const pending = new Set<Promise<unknown>>()
  /** What the notifications do in a moment, which the test lets come. */
  let later: (() => Promise<unknown>)[] = []
  /** The wake-ups counted on each day of the clock. */
  const wakes = new Map<string, number>()
  let ids = 0
  /** The agents as one process runs them over the shared storage, named `holder`. */
  const processOf = (holder: string) =>
    createAgents({
      store: used,
      journal: options.journal ? options.journal(journal) : journal,
      model: () => ({
        ...model,
        stream: (request) =>
          Stream.tap(model.stream(request), () =>
            Effect.sync(() => clock.advance(options.modelMs ?? 0)),
          ),
      }),
      personName: async (personId) => personId,
      skillsOfOthers: async () => ok([]),
      languageOf: async () => 'en',
      usernames: async () => new Map(),
      managed: async () => new Set<string>(),
      apart: async () => false,
      sharedRooms: async () => ok(new Set<string>()),
      permissions: deciding({ store: permissions }),
      answers: permissions,
      toolSources: options.toolSources ?? (() => []),
      channels: () => options.channels ?? [channel],
      later: (_ms, work) => void later.push(work),
      ...(files ? { files } : {}),
      quotas: {
        takeWake: async (path, at) => {
          const day = at.toISOString().slice(0, 10)
          const count = (wakes.get(day) ?? 0) + 1
          if (options.wakeLimit !== undefined && count > options.wakeLimit)
            return fail({ _tag: 'WakeLimitReached', path, limit: options.wakeLimit })
          wakes.set(day, count)
          return ok(count)
        },
        setCap: async () => ok(undefined),
        setWakeLimit: async () => ok(undefined),
      },
      authorization:
        options.authorization ??
        fixedRolesAuthorization({
          guest: async (personId) => ok(personId.startsWith('guest:')),
          deactivated: async () => ok(false),
          access: { reaching: async () => ok([]) },
          orgs: {
            viewer: async (personId) =>
              ok({
                personId,
                instanceAdmin: false,
                organizations: new Map(
                  (options.memberships?.[personId] ?? []).map((id) => [id, 'member' as const]),
                ),
              }),
          },
        }),
      streamOf: (id) => `conversation:${id}`,
      log: sqliteSyncLog(db),
      seen: sqliteSeenStore(db, sqliteSyncLog),
      ...(options.live === undefined ? {} : { live: options.live }),
      now: () => clock.now,
      newId: () => `id${++ids}`,
      newToken: () => `token${++ids}`,
      holder,
      ...(options.stopWatchMs === undefined ? {} : { stopWatchMs: options.stopWatchMs }),
      background: (work) => {
        const tracked = work.finally(() => pending.delete(tracked))
        pending.add(tracked)
      },
    })
  const agents = processOf('test')
  await store.setNotificationSettings('ada', {
    targets: [{ channel: 'email', address: 'ada@example.org', minimum: 'low' }],
    quietHours: null,
  })
  /** Waits until no background work is left. */
  const settle = async () => {
    while (pending.size > 0) await Promise.all(pending)
  }
  return {
    /** Lets the moment pass that notifications wait before they go or leave. */
    async elapse() {
      await settle()
      clock.advance(GRACE_MS)
      // What asks for a moment more gets it too.
      while (later.length > 0) {
        const due = later
        later = []
        for (const work of due) await work()
        await settle()
      }
    },
    agents,
    /** What the person lets go ahead without asking. */
    permissions,
    /** Another process over the same storage, which holds no claim and runs nothing here. */
    another: () => processOf('other'),
    store,
    journal,
    model,
    files,
    channel,
    clock,
    db,
    log: sqliteSyncLog(db),
    settle,
    /** The conversation's current journal (ADR 0033), or the journal of that identifier. */
    async items(id: string): Promise<readonly Item[]> {
      const found = await store.conversation(id)
      return journal.read(found.ok && found.value ? currentJournal(found.value) : id)
    },
    /** A journal by its own identifier, such as one a rewrite replaced. */
    journalItems: (journalId: string): Promise<readonly Item[]> => journal.read(journalId),
    close,
  }
}

export const texts = (items: readonly Item[]) =>
  items.flatMap((i) =>
    i.kind === 'text'
      ? [`assistant: ${i.text}`]
      : i.kind === 'message'
        ? [`person: ${i.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}`]
        : [],
  )
