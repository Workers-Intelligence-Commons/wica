import { journalOf } from '@workers-intelligence-commons/wica-client/protocol'
import {
  and,
  asc,
  desc,
  eq,
  gte,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import { titleWords } from '../../port.ts'
import { heldRun } from '../../runs.ts'
import { chunks, type SqliteSyncDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn, SyncStorageFailure } from '../../../sync/port.ts'
import type {
  AgentStore,
  Check,
  Conversation,
  Place,
  StorageUnavailable,
  Timer,
  Wake,
} from '../../port.ts'
import {
  changedColumns,
  changedConversation,
  checkChange,
  checkColumns,
  checkRow,
  checksErased,
  conversationColumns,
  encodeWake,
  entryChanged,
  indexChanges,
  likePattern,
  membersOf,
  membersRead,
  newConversationRow,
  toCheck,
  toConversation,
  keptRow,
  toKept,
  toQueuedWake,
  toSettings,
  timerChange,
  lookColumn,
  sheetChange,
  sheetChanges,
  sheetColumn,
  timersErased,
  toTimer,
  stopByColumn,
  stopperOf,
} from '../rows.ts'
import {
  agentChecks,
  agentEmbeddings,
  agentHeldNotifications,
  agentPersonSettings,
  agentQueue,
  conversations,
  agentTimers,
  channelMembers,
  rooms,
} from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

type Tx = SqliteSyncDatabase

/** The columns that hold the conversation itself, without its queue, claim and memory. */
const STALE = { _tag: 'Stale' } as const

const rowColumns = {
  id: conversations.id,
  owner: conversations.owner,
  organizationId: conversations.organizationId,
  agent: conversations.agent,
  madeBy: conversations.madeBy,
  place: conversations.place,
  ...membersRead(sql`json_group_array(agent_id)`),
  title: conversations.title,
  instructions: conversations.instructions,
  model: conversations.model,
  reasoning: conversations.reasoning,
  toolMode: conversations.toolMode,
  stopped: conversations.stopped,
  webhookToken: conversations.webhookToken,
  rewrites: conversations.rewrites,
  branch: conversations.branch,
  branches: conversations.branches,
  earlier: conversations.earlier,
  toolsChanged: conversations.toolsChanged,
  folder: conversations.folder,
  favorite: conversations.favorite,
  hidden: conversations.hidden,
  sheet: conversations.sheet,
  look: conversations.look,
  createdAt: conversations.createdAt,
  deletedAt: conversations.deletedAt,
}

/** A timer that was not cancelled. */
const planned = isNull(agentTimers.cancelledAt)

/** `timer` as long as it waits for the moment it names. */
const stillWaits = (timer: Timer) =>
  and(
    eq(agentTimers.agentId, timer.agentId),
    eq(agentTimers.id, timer.id),
    eq(agentTimers.nextAt, timer.nextAt),
    planned,
  )

/** A timer whose conversation is not in the trash, where its timers wait. */
const notTrashed = (tx: Tx) =>
  notExists(
    tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.id, agentTimers.agentId), isNotNull(conversations.deletedAt))),
  )

/**
 * A timer of an agent that is not waiting for another reason. One parameter holds the agents, as
 * JSON, so that their number never meets the limit of parameters of a statement.
 */
const notWaiting = (waiting: readonly string[] | undefined) =>
  waiting === undefined || waiting.length === 0
    ? undefined
    : sql`${agentTimers.agentId} NOT IN (SELECT value FROM json_each(${JSON.stringify(waiting)}))`

/** A check of an agent that is not waiting for another reason, whose names go as one JSON. */
const checkNotWaiting = (waiting: readonly string[] | undefined) =>
  waiting === undefined || waiting.length === 0
    ? undefined
    : sql`${agentChecks.agentId} NOT IN (SELECT value FROM json_each(${JSON.stringify(waiting)}))`

/** Those that were not ended. */
const goesOn = isNull(agentChecks.cancelledAt)
const theCheck = (agentId: string, checkId: string) =>
  and(eq(agentChecks.agentId, agentId), eq(agentChecks.id, checkId), goesOn)

/** What a check becomes as it ends: its run under way is held, and due once it is put back. */
const ended = (row: typeof agentChecks.$inferSelect, at: Date) => {
  const { run } = toCheck(row)
  return {
    cancelledAt: at,
    ...(run === null ? {} : { ...checkColumns({ run: heldRun(run) }), nextAt: at }),
    version: row.version + 1,
  }
}

/** A check whose conversation is neither in the trash nor stopped, where its checks wait. */
const checkAwake = (tx: Tx) =>
  notExists(
    tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.id, agentChecks.agentId),
          or(isNotNull(conversations.deletedAt), eq(conversations.stopped, true)),
        ),
      ),
  )

const conversationRow = (tx: Tx, id: string) =>
  tx.select(rowColumns).from(conversations).where(eq(conversations.id, id)).get()

/** Writes who is in the channel; nothing for any other conversation. */
function putMembers(
  tx: Tx,
  channelId: string,
  place: Place | null | undefined,
  away: readonly string[],
) {
  if (place?.kind !== 'channel') return
  tx.delete(channelMembers).where(eq(channelMembers.channelId, channelId)).run()
  const members = membersOf(channelId, place, away)
  if (members.length > 0) tx.insert(channelMembers).values(members).run()
}

/** Queues a wake-up inside a transaction; with a key already queued, returns that one. */
function enqueueIn(tx: Tx, agentId: string, wake: Wake, at: Date) {
  if (wake.key !== undefined) {
    const existing = tx
      .select()
      .from(agentQueue)
      .where(and(eq(agentQueue.agentId, agentId), eq(agentQueue.key, wake.key)))
      .get()
    if (existing) return toQueuedWake(existing)
  }
  const counter = tx
    .update(conversations)
    .set({ queueSeq: sql`${conversations.queueSeq} + 1` })
    .where(eq(conversations.id, agentId))
    .returning({ seq: conversations.queueSeq })
    .get()
  if (counter === undefined) throw new Error(`no conversation ${agentId}`)
  const row = {
    agentId,
    seq: counter.seq,
    key: wake.key ?? null,
    wake: encodeWake(wake),
    queuedAt: at,
  }
  tx.insert(agentQueue).values(row).run()
  return toQueuedWake(row)
}

/** Whose index names what the agent planned, and where it works. */
const seatOf = (tx: Tx, agentId: string) =>
  tx
    .select({ owner: conversations.owner, place: conversations.place })
    .from(conversations)
    .where(eq(conversations.id, agentId))
    .get()

const checksCounted = (tx: Tx, agentId: string) =>
  tx
    .select({ id: agentChecks.id })
    .from(agentChecks)
    .where(and(eq(agentChecks.agentId, agentId), goesOn))
    .all().length

/** Queues `wake` and returns the place it took; `null` when it was in the queue already. */
const placeTaken = (tx: Tx, agentId: string, wake: Wake, at: Date): number | null => {
  const queued = tx
    .select({ seq: agentQueue.seq })
    .from(agentQueue)
    .where(eq(agentQueue.agentId, agentId))
    .all()
  const { seq } = enqueueIn(tx, agentId, wake, at)
  return queued.some((place) => place.seq === seq) ? null : seq
}

const leaveQueue = (tx: Tx, agentId: string, place: number | null) => {
  if (place !== null)
    tx.delete(agentQueue)
      .where(and(eq(agentQueue.agentId, agentId), eq(agentQueue.seq, place)))
      .run()
}

/** Whether the place of a conversation says anything under `field`. */
const has = (field: string) =>
  sql`json_extract(${conversations.place}, ${`$.${field}`}) IS NOT NULL`

/**
 * The conversations' storage on SQLite with a synchronous driver, which Durable Objects and bun:sqlite
 * give. A change to a conversation and its change to the index stream run in one transaction.
 * `changed` wakes the readers of the streams a transaction changed, once it committed. `apart` says
 * that other databases keep the agents of other people, so a channel may hold one this one lacks.
 */
export function sqliteAgentStore(
  db: SqliteSyncDatabase,
  logOn: SyncLogOn<SqliteSyncDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
  apart = false,
): AgentStore {
  /** The agents of the channel that another database keeps. */
  const awayFrom = (tx: Tx, place: Place | null | undefined): readonly string[] => {
    if (!apart || place?.kind !== 'channel' || place.members.length === 0) return []
    const here = tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(inArray(conversations.id, [...place.members]))
      .all()
    return place.members.filter((id) => !here.some((it) => it.id === id))
  }

  /**
   * Runs `work` in one synchronous transaction. The log's appends inside it write before their
   * promises settle; a failed one is known only once the transaction committed, so `undo` then
   * restores what `work` changed.
   */
  async function withIndex<A>(
    work: (tx: Tx, index: (stream: string, change: ChangeInput) => void) => A,
    undo: () => void,
  ): Promise<Result<A, StorageUnavailable>> {
    const appended: Promise<Result<unknown, SyncStorageFailure>>[] = []
    const streams = new Set<string>()
    let value: A
    try {
      value = db.transaction((tx) =>
        work(tx, (stream, change) => {
          streams.add(stream)
          appended.push(logOn(tx).append(stream, [change]))
        }),
      )
    } catch (cause) {
      return unavailable(cause)
    }
    for (const result of await Promise.all(appended)) {
      if (!result.ok) {
        try {
          undo()
        } catch {
          // The failure below names what was meant; a failed undo leaves the change without its index entry.
        }
        return unavailable(result.failure.cause)
      }
    }
    for (const stream of streams) await changed(stream)
    return ok(value)
  }

  const settingsRow = (personId: string) =>
    db.select().from(agentPersonSettings).where(eq(agentPersonSettings.personId, personId)).get()

  /**
   * Runs `work` on the timers of an agent in one transaction. `entry` writes a timer's entry in the
   * index of the agent's person, or takes it out. When the entry failed, the timers are put back as
   * they were, and `undo` takes back what else `work` changed.
   */
  const withTimers = <A>(
    agentId: string,
    work: (tx: Tx, entry: (timer: Timer, waits: boolean) => void) => A,
    undo: (tx: Tx) => void = () => {},
  ): Promise<Result<A, StorageUnavailable>> => {
    const ofAgent = eq(agentTimers.agentId, agentId)
    let before: (typeof agentTimers.$inferSelect)[] = []
    return withIndex(
      (tx, index) => {
        before = tx.select().from(agentTimers).where(ofAgent).all()
        const conversation = seatOf(tx, agentId)
        return work(tx, (timer, waits) => {
          const entry = conversation && timerChange(timer, conversation, waits)
          if (entry) index(entry.stream, entry.change)
        })
      },
      () =>
        db.transaction((tx) => {
          tx.delete(agentTimers).where(ofAgent).run()
          if (before.length > 0) tx.insert(agentTimers).values(before).run()
          undo(tx)
        }),
    )
  }

  /**
   * The same on one check of an agent: `entry` writes its entry in the index or takes it out, and a
   * failed one puts the check back as it was.
   */
  const withCheck = <A>(
    agentId: string,
    checkId: string,
    work: (tx: Tx, entry: (check: Check, there: boolean) => void) => A,
    undo: (tx: Tx) => void = () => {},
  ): Promise<Result<A, StorageUnavailable>> => {
    const same = and(eq(agentChecks.agentId, agentId), eq(agentChecks.id, checkId))
    let before: typeof agentChecks.$inferSelect | undefined
    return withIndex(
      (tx, index) => {
        before = tx.select().from(agentChecks).where(same).get()
        return work(tx, (check, there) => {
          const conversation = seatOf(tx, agentId)
          if (!conversation) return
          const { stream, change } = checkChange(check, conversation, there)
          index(stream, change)
        })
      },
      () =>
        db.transaction((tx) => {
          tx.delete(agentChecks).where(same).run()
          if (before !== undefined) tx.insert(agentChecks).values(before).run()
          undo(tx)
        }),
    )
  }

  return {
    async openRoom(id, personId) {
      try {
        db.insert(rooms).values({ id, personId }).onConflictDoNothing().run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async createConversation(conversation, first) {
      return withIndex(
        (tx, index) => {
          tx.insert(rooms)
            .values({ id: conversation.id, personId: conversation.owner })
            .onConflictDoNothing()
            .run()
          const away = awayFrom(tx, conversation.place)
          tx.insert(conversations).values(newConversationRow(conversation, away)).run()
          putMembers(tx, conversation.id, conversation.place, away)
          if (first) enqueueIn(tx, conversation.id, first, conversation.createdAt)
          for (const entry of indexChanges(conversation)) index(entry.stream, entry.change)
          return conversation
        },
        () => db.delete(rooms).where(eq(rooms.id, conversation.id)).run(),
      )
    },
    async conversation(id) {
      try {
        const row = conversationRow(db, id)
        return ok(row ? toConversation(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async cutShort() {
      try {
        const rows = db
          .select({ id: conversations.id })
          .from(conversations)
          .where(
            or(
              and(
                eq(conversations.agent, 'channel'),
                isNull(conversations.deletedAt),
                has('handing'),
              ),
              and(eq(conversations.agent, 'seat'), or(has('owes'), has('leaving'))),
            ),
          )
          .orderBy(asc(conversations.id))
          .all()
        return ok(rows.map(({ id }) => id))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentsOf(owner, kind) {
      try {
        const rows = db
          .select(rowColumns)
          .from(conversations)
          .where(
            and(
              eq(conversations.owner, owner),
              kind === null ? isNull(conversations.agent) : eq(conversations.agent, kind),
            ),
          )
          .orderBy(asc(conversations.createdAt), asc(conversations.id))
          .all()
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async seatsOf(id) {
      try {
        const rows = db
          .select(rowColumns)
          .from(conversations)
          .where(
            and(
              eq(conversations.agent, 'seat'),
              or(
                sql`json_extract(${conversations.place}, '$.channel') = ${id}`,
                sql`json_extract(${conversations.place}, '$.agent') = ${id}`,
              ),
            ),
          )
          .orderBy(asc(conversations.createdAt), asc(conversations.id))
          .all()
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async channelsWith(agentId) {
      try {
        const rows = db
          .select(rowColumns)
          .from(conversations)
          .where(
            inArray(
              conversations.id,
              db
                .select({ id: channelMembers.channelId })
                .from(channelMembers)
                .where(eq(channelMembers.agentId, agentId)),
            ),
          )
          .orderBy(asc(conversations.createdAt), asc(conversations.id))
          .all()
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async updateConversation(id, change) {
      let before: Conversation | undefined
      const result = await withIndex(
        (tx, index) => {
          const row = conversationRow(tx, id)
          if (row === undefined) return null
          before = toConversation(row)
          const away = awayFrom(tx, change.place)
          const columns = changedColumns(change, away)
          if (Object.keys(columns).length > 0) {
            tx.update(conversations).set(columns).where(eq(conversations.id, id)).run()
          }
          putMembers(tx, id, change.place, away)
          const after = changedConversation(before, change)
          for (const entry of indexChanges(after)) index(entry.stream, entry.change)
          return after
        },
        () => {
          if (!before) return
          const away = awayFrom(db, before.place)
          db.update(conversations)
            .set(conversationColumns(before, away))
            .where(eq(conversations.id, id))
            .run()
          putMembers(db, id, before.place, away)
        },
      )
      if (!result.ok) return result
      return result.value === null
        ? fail({ _tag: 'UnknownConversation', conversationId: id })
        : ok(result.value)
    },
    async writeSheet(id, sheet, revision) {
      let before: Conversation | undefined
      const result = await withIndex(
        (tx, index) => {
          const row = conversationRow(tx, id)
          if (row === undefined) return null
          const conversation = toConversation(row)
          if ((conversation.sheet?.revision ?? 0) !== revision) return STALE
          before = conversation
          tx.update(conversations)
            .set({ sheet: sheetColumn(sheet) })
            .where(eq(conversations.id, id))
            .run()
          const after = { ...conversation, sheet }
          const entry = sheetChange(after)
          index(entry.stream, entry.change)
          return after
        },
        () => {
          if (before)
            db.update(conversations)
              .set({ sheet: sheetColumn(before.sheet) })
              .where(eq(conversations.id, id))
              .run()
        },
      )
      if (!result.ok) return result
      const { value } = result
      if (value === null) return fail({ _tag: 'UnknownConversation', conversationId: id })
      return '_tag' in value ? fail(value) : ok(value)
    },
    async writeLook(id, look, revision) {
      let before: Conversation | undefined
      const result = await withIndex(
        (tx, index) => {
          const row = conversationRow(tx, id)
          if (row === undefined) return null
          const conversation = toConversation(row)
          if ((conversation.look?.revision ?? 0) !== revision) return STALE
          before = conversation
          tx.update(conversations)
            .set({ look: lookColumn(look) })
            .where(eq(conversations.id, id))
            .run()
          const after = { ...conversation, look }
          for (const entry of indexChanges(after)) index(entry.stream, entry.change)
          return after
        },
        () => {
          if (before)
            db.update(conversations)
              .set({ look: lookColumn(before.look) })
              .where(eq(conversations.id, id))
              .run()
        },
      )
      if (!result.ok) return result
      const { value } = result
      if (value === null) return fail({ _tag: 'UnknownConversation', conversationId: id })
      return '_tag' in value ? fail(value) : ok(value)
    },
    async agentByWebhook(token) {
      try {
        const row = db
          .select(rowColumns)
          .from(conversations)
          .where(eq(conversations.webhookToken, token))
          .get()
        return ok(row ? toConversation(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async searchConversations(owner, query, limit) {
      try {
        const words = titleWords(query).map(
          (w) => sql`lower(${conversations.title}) like ${likePattern(w)} escape '\\'`,
        )
        const rows = db
          .select(rowColumns)
          .from(conversations)
          .where(
            and(
              eq(conversations.owner, owner),
              isNull(conversations.agent),
              isNull(conversations.deletedAt),
              ...words,
            ),
          )
          .orderBy(desc(conversations.createdAt), asc(conversations.id))
          .limit(limit)
          .all()
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async trash(id, at) {
      let before: Conversation | undefined
      const result = await withIndex(
        (tx, index) => {
          const row = conversationRow(tx, id)
          if (row === undefined) return null
          const conversation = toConversation(row)
          // Going in, one already in the trash keeps its date.
          if ((at === null) === (conversation.deletedAt === null)) return conversation
          before = conversation
          tx.update(conversations).set({ deletedAt: at }).where(eq(conversations.id, id)).run()
          const after = { ...conversation, deletedAt: at }
          for (const entry of [...indexChanges(after), ...sheetChanges(after)])
            index(entry.stream, entry.change)
          return after
        },
        () => {
          if (before)
            db.update(conversations)
              .set({ deletedAt: before.deletedAt })
              .where(eq(conversations.id, id))
              .run()
        },
      )
      if (!result.ok) return result
      return result.value === null
        ? fail({ _tag: 'UnknownConversation', conversationId: id })
        : ok(result.value)
    },
    async trashedBefore(before, limit) {
      try {
        const rows = db
          .select(rowColumns)
          .from(conversations)
          .where(lte(conversations.deletedAt, before))
          .orderBy(asc(conversations.deletedAt), asc(conversations.id))
          .limit(limit)
          .all()
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async firstTrashedAt() {
      try {
        const row = db
          .select({ at: conversations.deletedAt })
          .from(conversations)
          .where(isNotNull(conversations.deletedAt))
          .orderBy(asc(conversations.deletedAt))
          .limit(1)
          .get()
        return ok(row?.at ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async erase(ids) {
      if (ids.length === 0) return ok(undefined)
      const list = [...ids]
      // Nothing can be undone once the rows are gone: an index entry whose removal failed stays,
      // naming a conversation that no longer exists, and the failure says so.
      return withIndex(
        (tx, index) => {
          const timers = tx
            .delete(agentTimers)
            .where(inArray(agentTimers.agentId, list))
            .returning()
            .all()
          const checks = tx
            .delete(agentChecks)
            .where(inArray(agentChecks.agentId, list))
            .returning()
            .all()
          const erased = tx
            .delete(conversations)
            .where(inArray(conversations.id, list))
            .returning(rowColumns)
            .all()
            .map(toConversation)
          // What else is of these rooms goes with them.
          tx.delete(rooms).where(inArray(rooms.id, list)).run()
          for (const conversation of erased)
            for (const entry of [...indexChanges(conversation), ...sheetChanges(conversation)])
              index(entry.stream, { key: entry.change.key, value: null })
          for (const { stream, change } of [
            ...timersErased(timers, erased),
            ...checksErased(checks, erased),
          ])
            index(stream, change)
        },
        () => {},
      )
    },
    async askedBy(personId) {
      try {
        const timers = db
          .select()
          .from(agentTimers)
          .where(and(eq(agentTimers.askedBy, personId), planned))
          .all()
        const checks = db
          .select()
          .from(agentChecks)
          .where(and(eq(agentChecks.askedBy, personId), goesOn))
          .all()
        return ok({ timers: timers.map(toTimer), checks: checks.map(toCheck) })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forgetPerson(personId) {
      try {
        db.transaction((tx) => {
          tx.delete(agentPersonSettings).where(eq(agentPersonSettings.personId, personId)).run()
          tx.delete(agentHeldNotifications)
            .where(eq(agentHeldNotifications.personId, personId))
            .run()
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async memory(agentId) {
      try {
        const row = db
          .select({ memory: conversations.memory })
          .from(conversations)
          .where(eq(conversations.id, agentId))
          .get()
        return ok(row?.memory ?? '')
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setMemory(agentId, text) {
      try {
        db.update(conversations).set({ memory: text }).where(eq(conversations.id, agentId)).run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async enqueue(agentId, wake, at) {
      try {
        return ok(db.transaction((tx) => enqueueIn(tx, agentId, wake, at)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async queued(agentId) {
      try {
        const rows = db
          .select()
          .from(agentQueue)
          .where(eq(agentQueue.agentId, agentId))
          .orderBy(asc(agentQueue.seq))
          .all()
        return ok(rows.map(toQueuedWake))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dequeue(agentId, seq) {
      try {
        db.delete(agentQueue)
          .where(and(eq(agentQueue.agentId, agentId), eq(agentQueue.seq, seq)))
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentsWithQueue() {
      try {
        const rows = db
          .selectDistinct({ agentId: agentQueue.agentId })
          .from(agentQueue)
          .orderBy(asc(agentQueue.agentId))
          .all()
        return ok(rows.map((r) => r.agentId))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async claim(agentId, holder, now, until) {
      try {
        const row = db
          .update(conversations)
          .set({ claimHolder: holder, claimUntil: until })
          .where(
            and(
              eq(conversations.id, agentId),
              or(
                isNull(conversations.claimHolder),
                eq(conversations.claimHolder, holder),
                lte(conversations.claimUntil, now),
              ),
            ),
          )
          .returning({ id: conversations.id })
          .get()
        if (row !== undefined) return ok(undefined)
        const current = db
          .select({ holder: conversations.claimHolder })
          .from(conversations)
          .where(eq(conversations.id, agentId))
          .get()
        if (current === undefined) return unavailable(`no agent ${agentId}`)
        return fail({ _tag: 'ClaimTaken', holder: current.holder ?? '' })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async running(ids, now) {
      try {
        const running: string[] = []
        for (const some of chunks(ids)) {
          const rows = db
            .select({ id: conversations.id })
            .from(conversations)
            .where(and(inArray(conversations.id, some), gt(conversations.claimUntil, now)))
            .all()
          running.push(...rows.map(({ id }) => id))
        }
        return ok(running)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async release(agentId, holder) {
      try {
        db.update(conversations)
          .set({ claimHolder: null, claimUntil: null })
          .where(and(eq(conversations.id, agentId), eq(conversations.claimHolder, holder)))
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async requestStop(agentId, by) {
      try {
        db.update(conversations)
          .set({ stopRequested: true, stopBy: stopByColumn(by) })
          .where(eq(conversations.id, agentId))
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async stopAsked(agentId) {
      try {
        const row = db
          .select({ by: conversations.stopBy })
          .from(conversations)
          .where(and(eq(conversations.id, agentId), eq(conversations.stopRequested, true)))
          .get()
        return ok(row === undefined ? null : stopperOf(row.by))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeStop(agentId) {
      try {
        const asked = db
          .select({ by: conversations.stopBy })
          .from(conversations)
          .where(and(eq(conversations.id, agentId), eq(conversations.stopRequested, true)))
          .get()
        if (asked === undefined) return ok(null)
        db.update(conversations)
          .set({ stopRequested: false, stopBy: null })
          .where(eq(conversations.id, agentId))
          .run()
        return ok(stopperOf(asked.by))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async setTimer(timer) {
      const { setBy, askedBy, note, nextAt, everyMs, movedFrom } = timer
      return withTimers(timer.agentId, (tx, entry) => {
        tx.insert(agentTimers)
          .values(timer)
          .onConflictDoUpdate({
            target: [agentTimers.agentId, agentTimers.id],
            set: { setBy, askedBy, note, nextAt, everyMs, movedFrom, cancelledAt: null },
          })
          .run()
        entry(timer, true)
      })
    },
    async cancelTimer(agentId, timerId, at, keptSince) {
      return withTimers(agentId, (tx, entry) => {
        tx.delete(agentTimers)
          .where(and(eq(agentTimers.agentId, agentId), lt(agentTimers.cancelledAt, keptSince)))
          .run()
        const row = tx
          .update(agentTimers)
          .set({ cancelledAt: at })
          .where(and(eq(agentTimers.agentId, agentId), eq(agentTimers.id, timerId), planned))
          .returning()
          .get()
        if (row === undefined) return false
        entry(toTimer(row), false)
        return true
      })
    },
    async restoreTimer(agentId, timerId, since) {
      return withTimers(agentId, (tx, entry) => {
        const row = tx
          .update(agentTimers)
          .set({ cancelledAt: null })
          .where(
            and(
              eq(agentTimers.agentId, agentId),
              eq(agentTimers.id, timerId),
              gte(agentTimers.cancelledAt, since),
            ),
          )
          .returning()
          .get()
        if (row === undefined) return null
        const timer = toTimer(row)
        entry(timer, true)
        return timer
      })
    },
    async moveTimer(timer, { nextAt, movedFrom }) {
      return withTimers(timer.agentId, (tx, entry) => {
        const row = tx
          .update(agentTimers)
          .set({ nextAt, movedFrom })
          .where(stillWaits(timer))
          .returning()
          .get()
        if (row === undefined) return false
        entry(toTimer(row), true)
        return true
      })
    },
    async timersOf(agentId) {
      try {
        const rows = db
          .select()
          .from(agentTimers)
          .where(and(eq(agentTimers.agentId, agentId), planned))
          .orderBy(asc(agentTimers.nextAt), asc(agentTimers.id))
          .all()
        return ok(rows.map(toTimer))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dueTimers(now, limit, waiting) {
      try {
        const rows = db
          .select()
          .from(agentTimers)
          .where(and(lte(agentTimers.nextAt, now), planned, notTrashed(db), notWaiting(waiting)))
          .orderBy(asc(agentTimers.nextAt), asc(agentTimers.agentId), asc(agentTimers.id))
          .limit(limit)
          .all()
        return ok(rows.map(toTimer))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextTimerAt(waiting) {
      try {
        const row = db
          .select({ nextAt: agentTimers.nextAt })
          .from(agentTimers)
          .where(and(planned, notTrashed(db), notWaiting(waiting)))
          .orderBy(asc(agentTimers.nextAt))
          .limit(1)
          .get()
        return ok(row?.nextAt ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async fireTimer(timer, next, wake, at) {
      let took: number | null = null
      return withTimers(
        timer.agentId,
        (tx, entry) => {
          const still = stillWaits(timer)
          const moved =
            next === null
              ? tx.delete(agentTimers).where(still).returning().all()
              : tx
                  .update(agentTimers)
                  .set({ nextAt: next, movedFrom: null })
                  .where(still)
                  .returning()
                  .all()
          const [row] = moved
          if (row === undefined) return false
          took = placeTaken(tx, timer.agentId, wake, at)
          entry(toTimer(row), next !== null)
          return true
        },
        (tx) => leaveQueue(tx, timer.agentId, took),
      )
    },

    async addCheck(check, most) {
      return withCheck(check.agentId, check.id, (tx, entry) => {
        if (checksCounted(tx, check.agentId) >= most) return false
        const added = tx
          .insert(agentChecks)
          .values(checkRow(check))
          .onConflictDoNothing()
          .returning({ id: agentChecks.id })
          .all()
        if (added.length === 0) return false
        entry(check, true)
        return true
      })
    },
    async check(agentId, checkId) {
      try {
        const row = db.select().from(agentChecks).where(theCheck(agentId, checkId)).get()
        return ok(row ? toCheck(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async checksOf(agentId) {
      try {
        const rows = db
          .select()
          .from(agentChecks)
          .where(and(eq(agentChecks.agentId, agentId), goesOn))
          .orderBy(asc(agentChecks.createdAt), asc(agentChecks.id))
          .all()
        return ok(rows.map(toCheck))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async cancelCheck(agentId, checkId, at) {
      return withCheck(agentId, checkId, (tx, entry) => {
        const row = tx.select().from(agentChecks).where(theCheck(agentId, checkId)).get()
        if (row === undefined) return false
        const same = and(eq(agentChecks.agentId, agentId), eq(agentChecks.id, checkId))
        if (at === null) tx.delete(agentChecks).where(same).run()
        else tx.update(agentChecks).set(ended(row, at)).where(same).run()
        entry(toCheck(row), false)
        return true
      })
    },
    async restoreCheck(agentId, checkId, since, most) {
      const ofIt = and(
        eq(agentChecks.agentId, agentId),
        eq(agentChecks.id, checkId),
        gte(agentChecks.cancelledAt, since),
      )
      return withCheck(agentId, checkId, (tx, entry) => {
        const kept = tx.select({ id: agentChecks.id }).from(agentChecks).where(ofIt).get()
        if (kept === undefined) return null
        if (checksCounted(tx, agentId) >= most) return 'full'
        const row = tx.update(agentChecks).set({ cancelledAt: null }).where(ofIt).returning().get()
        if (row === undefined) return null
        const check = toCheck(row)
        entry(check, true)
        return check
      })
    },
    async endedChecks(of) {
      try {
        const rows = db
          .select({ agentId: agentChecks.agentId, id: agentChecks.id })
          .from(agentChecks)
          .where(
            'agentId' in of
              ? and(eq(agentChecks.agentId, of.agentId), isNotNull(agentChecks.cancelledAt))
              : lt(agentChecks.cancelledAt, of.before),
          )
          .all()
        return ok(rows)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async eraseEndedChecks(before) {
      try {
        db.delete(agentChecks).where(lt(agentChecks.cancelledAt, before)).run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dueChecks(now, limit, waiting) {
      try {
        const rows = db
          .select()
          .from(agentChecks)
          .where(
            and(lte(agentChecks.nextAt, now), goesOn, checkAwake(db), checkNotWaiting(waiting)),
          )
          .orderBy(asc(agentChecks.nextAt), asc(agentChecks.agentId), asc(agentChecks.id))
          .limit(limit)
          .all()
        return ok(rows.map(toCheck))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextCheckAt(waiting) {
      try {
        const row = db
          .select({ nextAt: agentChecks.nextAt })
          .from(agentChecks)
          .where(
            and(isNotNull(agentChecks.nextAt), goesOn, checkAwake(db), checkNotWaiting(waiting)),
          )
          .orderBy(asc(agentChecks.nextAt))
          .limit(1)
          .get()
        return ok(row?.nextAt ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async moveCheck(check, change, wake) {
      let took: number | null = null
      return withCheck(
        check.agentId,
        check.id,
        (tx, entry) => {
          const row = tx
            .update(agentChecks)
            .set({ ...checkColumns(change), version: check.version + 1 })
            .where(and(theCheck(check.agentId, check.id), eq(agentChecks.version, check.version)))
            .returning()
            .get()
          if (row === undefined) return null
          if (wake !== undefined) took = placeTaken(tx, check.agentId, wake.wake, wake.at)
          const moved = toCheck(row)
          if (entryChanged(check, moved)) entry(moved, true)
          return moved
        },
        (tx) => leaveQueue(tx, check.agentId, took),
      )
    },

    async notificationSettings(personId) {
      try {
        return ok(toSettings(settingsRow(personId)?.notifications))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setNotificationSettings(personId, change) {
      try {
        db.transaction((tx) => {
          const row = tx
            .select({ notifications: agentPersonSettings.notifications })
            .from(agentPersonSettings)
            .where(eq(agentPersonSettings.personId, personId))
            .get()
          const notifications = JSON.stringify(
            typeof change === 'function' ? change(toSettings(row?.notifications)) : change,
          )
          tx.insert(agentPersonSettings)
            .values({ personId, notifications, rules: null })
            .onConflictDoUpdate({ target: agentPersonSettings.personId, set: { notifications } })
            .run()
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async holdNotification(notification) {
      try {
        db.insert(agentHeldNotifications).values(keptRow(notification)).onConflictDoNothing().run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dueNotifications(now) {
      try {
        const rows = db
          .select()
          .from(agentHeldNotifications)
          .where(and(isNull(agentHeldNotifications.sentAt), lte(agentHeldNotifications.until, now)))
          .orderBy(asc(agentHeldNotifications.until), asc(agentHeldNotifications.id))
          .all()
        return ok(rows.map(toKept))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextNotificationAt() {
      try {
        const rows = db
          .select({ until: agentHeldNotifications.until })
          .from(agentHeldNotifications)
          .where(isNull(agentHeldNotifications.sentAt))
          .orderBy(asc(agentHeldNotifications.until))
          .limit(1)
          .all()
        return ok(rows[0]?.until ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async postponeNotification(id, until) {
      try {
        db.update(agentHeldNotifications)
          .set({ until })
          .where(and(eq(agentHeldNotifications.id, id), isNull(agentHeldNotifications.sentAt)))
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeNotification(id, at) {
      try {
        const rows = db
          .update(agentHeldNotifications)
          .set({ sentAt: at })
          .where(and(eq(agentHeldNotifications.id, id), isNull(agentHeldNotifications.sentAt)))
          .returning({ id: agentHeldNotifications.id })
          .all()
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async sentNotifications(personId) {
      try {
        const rows = db
          .select()
          .from(agentHeldNotifications)
          .where(
            and(
              eq(agentHeldNotifications.personId, personId),
              isNotNull(agentHeldNotifications.sentAt),
            ),
          )
          .orderBy(asc(agentHeldNotifications.sentAt), asc(agentHeldNotifications.id))
          .all()
        return ok(rows.map(toKept))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async releaseNotification(id) {
      try {
        const rows = db
          .delete(agentHeldNotifications)
          .where(eq(agentHeldNotifications.id, id))
          .returning({ id: agentHeldNotifications.id })
          .all()
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async embeddings(conversationId, source) {
      try {
        const rows = db
          .select({ itemId: agentEmbeddings.itemId, vector: agentEmbeddings.vector })
          .from(agentEmbeddings)
          .where(
            and(
              eq(agentEmbeddings.conversationId, conversationId),
              eq(agentEmbeddings.source, source),
            ),
          )
          .all()
        return ok(new Map(rows.map((r) => [r.itemId, JSON.parse(r.vector) as number[]])))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putEmbeddings(conversationId, source, vectors) {
      try {
        if (vectors.size === 0) return ok(undefined)
        db.insert(agentEmbeddings)
          .values(
            [...vectors].map(([itemId, vector]) => ({
              conversationId,
              roomId: journalOf(conversationId).conversationId,
              itemId,
              vector: JSON.stringify(vector),
              source,
            })),
          )
          .onConflictDoUpdate({
            target: [agentEmbeddings.conversationId, agentEmbeddings.itemId],
            set: { vector: sql`excluded.vector`, source },
          })
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
