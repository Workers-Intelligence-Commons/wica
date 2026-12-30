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
  notInArray,
  or,
  sql,
} from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import { titleWords } from '../../port.ts'
import { heldRun } from '../../runs.ts'
import { chunks, type PostgresDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn } from '../../../sync/port.ts'
import type { AgentStore, Check, Place, StorageUnavailable, Timer, Wake } from '../../port.ts'
import {
  changedColumns,
  changedConversation,
  checkChange,
  checkColumns,
  checkRow,
  checksErased,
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

type Tx = PostgresDatabase

/** The columns that hold the conversation itself, without its queue, claim and memory. */
const STALE = { _tag: 'Stale' } as const

const rowColumns = {
  id: conversations.id,
  owner: conversations.owner,
  organizationId: conversations.organizationId,
  agent: conversations.agent,
  madeBy: conversations.madeBy,
  place: conversations.place,
  ...membersRead(sql`json_agg(agent_id order by position)::text`),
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

/** A timer of an agent that is not waiting for another reason. */
const notWaiting = (waiting: readonly string[] | undefined) =>
  waiting === undefined || waiting.length === 0
    ? undefined
    : notInArray(agentTimers.agentId, [...waiting])

/** A timer whose conversation is not in the trash, where its timers wait. */
const notTrashed = (tx: Tx) =>
  notExists(
    tx
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.id, agentTimers.agentId), isNotNull(conversations.deletedAt))),
  )

/** A check of an agent that is not waiting for another reason. */
const checkNotWaiting = (waiting: readonly string[] | undefined) =>
  waiting === undefined || waiting.length === 0
    ? undefined
    : notInArray(agentChecks.agentId, [...waiting])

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

const conversationRow = async (tx: Tx, id: string) => {
  const [row] = await tx.select(rowColumns).from(conversations).where(eq(conversations.id, id))
  return row
}

/** Writes who is in the channel; nothing for any other conversation. */
async function putMembers(tx: Tx, channelId: string, place: Place | null | undefined) {
  if (place?.kind !== 'channel') return
  await tx.delete(channelMembers).where(eq(channelMembers.channelId, channelId))
  const members = membersOf(channelId, place)
  if (members.length > 0) await tx.insert(channelMembers).values(members)
}

/** Queues a wake-up inside a transaction; with a key already queued, returns that one. */
async function enqueueIn(tx: Tx, agentId: string, wake: Wake, at: Date) {
  if (wake.key !== undefined) {
    const [existing] = await tx
      .select()
      .from(agentQueue)
      .where(and(eq(agentQueue.agentId, agentId), eq(agentQueue.key, wake.key)))
    if (existing) return toQueuedWake(existing)
  }
  // The update locks the conversation's row, so its wake-ups are numbered one after another.
  const [counter] = await tx
    .update(conversations)
    .set({ queueSeq: sql`${conversations.queueSeq} + 1` })
    .where(eq(conversations.id, agentId))
    .returning({ seq: conversations.queueSeq })
  if (counter === undefined) throw new Error(`no conversation ${agentId}`)
  const row = {
    agentId,
    seq: counter.seq,
    key: wake.key ?? null,
    wake: encodeWake(wake),
    queuedAt: at,
  }
  await tx.insert(agentQueue).values(row)
  return toQueuedWake(row)
}

/** Whose index names what the agent planned, and where it works. */
const seatOf = async (tx: Tx, agentId: string) => {
  const [conversation] = await tx
    .select({ owner: conversations.owner, place: conversations.place })
    .from(conversations)
    .where(eq(conversations.id, agentId))
  return conversation
}

/** How many checks the agent has; those that are added meanwhile wait until `tx` ends. */
const checksCounted = async (tx: Tx, agentId: string): Promise<number> => {
  await tx
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.id, agentId))
    .for('update')
  const kept = await tx
    .select({ id: agentChecks.id })
    .from(agentChecks)
    .where(and(eq(agentChecks.agentId, agentId), goesOn))
  return kept.length
}

/** Whether the place of a conversation says anything under `field`. */
const has = (field: string) => sql`${conversations.place}::jsonb ->> ${field}::text IS NOT NULL`

/**
 * The conversations' storage on Postgres. A change to a conversation and its change to the index
 * stream commit in one transaction. `changed` wakes the readers of the streams a transaction
 * changed, once it committed, so that they find the change.
 */
export function postgresAgentStore(
  db: PostgresDatabase,
  logOn: SyncLogOn<PostgresDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
): AgentStore {
  /** Runs `work` in one transaction with the index changes it asks for. */
  async function withIndex<A>(
    work: (tx: Tx, index: (stream: string, change: ChangeInput) => Promise<void>) => Promise<A>,
  ): Promise<Result<A, StorageUnavailable>> {
    const streams = new Set<string>()
    let value: A
    try {
      value = await db.transaction((tx) =>
        work(tx, async (stream, change) => {
          const appended = await logOn(tx).append(stream, [change])
          if (!appended.ok) throw appended.failure.cause
          streams.add(stream)
        }),
      )
    } catch (cause) {
      return unavailable(cause)
    }
    for (const stream of streams) await changed(stream)
    return ok(value)
  }

  const settingsRow = async (personId: string) => {
    const [row] = await db
      .select()
      .from(agentPersonSettings)
      .where(eq(agentPersonSettings.personId, personId))
    return row
  }

  /**
   * Runs `work` on the timers of an agent in one transaction. `entry` writes a timer's entry in the
   * index of the agent's person, or takes it out.
   */
  const withTimers = <A>(
    agentId: string,
    work: (tx: Tx, entry: (timer: Timer, waits: boolean) => Promise<void>) => Promise<A>,
  ): Promise<Result<A, StorageUnavailable>> =>
    withIndex(async (tx, index) => {
      const conversation = await seatOf(tx, agentId)
      return work(tx, async (timer, waits) => {
        const entry = conversation && timerChange(timer, conversation, waits)
        if (entry) await index(entry.stream, entry.change)
      })
    })

  /** Runs `work` on the checks of an agent in one transaction, with their entries as for timers. */
  const withChecks = <A>(
    agentId: string,
    work: (tx: Tx, entry: (check: Check, there: boolean) => Promise<void>) => Promise<A>,
  ): Promise<Result<A, StorageUnavailable>> =>
    withIndex(async (tx, index) =>
      work(tx, async (check, there) => {
        const conversation = await seatOf(tx, agentId)
        if (!conversation) return
        const { stream, change } = checkChange(check, conversation, there)
        await index(stream, change)
      }),
    )

  return {
    async openRoom(id, personId) {
      try {
        await db.insert(rooms).values({ id, personId }).onConflictDoNothing()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async createConversation(conversation, first) {
      return withIndex(async (tx, index) => {
        await tx
          .insert(rooms)
          .values({ id: conversation.id, personId: conversation.owner })
          .onConflictDoNothing()
        await tx.insert(conversations).values(newConversationRow(conversation))
        await putMembers(tx, conversation.id, conversation.place)
        if (first) await enqueueIn(tx, conversation.id, first, conversation.createdAt)
        for (const entry of indexChanges(conversation)) await index(entry.stream, entry.change)
        return conversation
      })
    },
    async conversation(id) {
      try {
        const row = await conversationRow(db, id)
        return ok(row ? toConversation(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async cutShort() {
      try {
        const rows = await db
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
        return ok(rows.map(({ id }) => id))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentsOf(owner, kind) {
      try {
        const rows = await db
          .select(rowColumns)
          .from(conversations)
          .where(
            and(
              eq(conversations.owner, owner),
              kind === null ? isNull(conversations.agent) : eq(conversations.agent, kind),
            ),
          )
          .orderBy(asc(conversations.createdAt), asc(conversations.id))
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async seatsOf(id) {
      try {
        const rows = await db
          .select(rowColumns)
          .from(conversations)
          .where(
            and(
              eq(conversations.agent, 'seat'),
              or(
                sql`${conversations.place}::jsonb ->> 'channel' = ${id}`,
                sql`${conversations.place}::jsonb ->> 'agent' = ${id}`,
              ),
            ),
          )
          .orderBy(asc(conversations.createdAt), asc(conversations.id))
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async channelsWith(agentId) {
      try {
        const rows = await db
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
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async updateConversation(id, change) {
      const result = await withIndex(async (tx, index) => {
        const row = await conversationRow(tx, id)
        if (row === undefined) return null
        const columns = changedColumns(change)
        if (Object.keys(columns).length > 0) {
          await tx.update(conversations).set(columns).where(eq(conversations.id, id))
        }
        await putMembers(tx, id, change.place)
        const after = changedConversation(toConversation(row), change)
        for (const entry of indexChanges(after)) await index(entry.stream, entry.change)
        return after
      })
      if (!result.ok) return result
      return result.value === null
        ? fail({ _tag: 'UnknownConversation', conversationId: id })
        : ok(result.value)
    },
    async writeSheet(id, sheet, revision) {
      const result = await withIndex(async (tx, index) => {
        // The row is locked first, so of two changes made at once the second sees the first.
        const [row] = await tx
          .select(rowColumns)
          .from(conversations)
          .where(eq(conversations.id, id))
          .for('update')
        if (row === undefined) return null
        const conversation = toConversation(row)
        if ((conversation.sheet?.revision ?? 0) !== revision) return STALE
        await tx
          .update(conversations)
          .set({ sheet: sheetColumn(sheet) })
          .where(eq(conversations.id, id))
        const after = { ...conversation, sheet }
        const entry = sheetChange(after)
        await index(entry.stream, entry.change)
        return after
      })
      if (!result.ok) return result
      const { value } = result
      if (value === null) return fail({ _tag: 'UnknownConversation', conversationId: id })
      return '_tag' in value ? fail(value) : ok(value)
    },
    async writeLook(id, look, revision) {
      const result = await withIndex(async (tx, index) => {
        // The row is locked first, so of two changes made at once the second sees the first.
        const [row] = await tx
          .select(rowColumns)
          .from(conversations)
          .where(eq(conversations.id, id))
          .for('update')
        if (row === undefined) return null
        const conversation = toConversation(row)
        if ((conversation.look?.revision ?? 0) !== revision) return STALE
        await tx
          .update(conversations)
          .set({ look: lookColumn(look) })
          .where(eq(conversations.id, id))
        const after = { ...conversation, look }
        for (const entry of indexChanges(after)) await index(entry.stream, entry.change)
        return after
      })
      if (!result.ok) return result
      const { value } = result
      if (value === null) return fail({ _tag: 'UnknownConversation', conversationId: id })
      return '_tag' in value ? fail(value) : ok(value)
    },
    async agentByWebhook(token) {
      try {
        const [row] = await db
          .select(rowColumns)
          .from(conversations)
          .where(eq(conversations.webhookToken, token))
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
        const rows = await db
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
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async trash(id, at) {
      const result = await withIndex(async (tx, index) => {
        // The row is locked first, so two requests move it one after the other.
        const [row] = await tx
          .select(rowColumns)
          .from(conversations)
          .where(eq(conversations.id, id))
          .for('update')
        if (row === undefined) return null
        const conversation = toConversation(row)
        // Going in, one already in the trash keeps its date.
        if ((at === null) === (conversation.deletedAt === null)) return conversation
        await tx.update(conversations).set({ deletedAt: at }).where(eq(conversations.id, id))
        const after = { ...conversation, deletedAt: at }
        for (const entry of [...indexChanges(after), ...sheetChanges(after)])
          await index(entry.stream, entry.change)
        return after
      })
      if (!result.ok) return result
      return result.value === null
        ? fail({ _tag: 'UnknownConversation', conversationId: id })
        : ok(result.value)
    },
    async trashedBefore(before, limit) {
      try {
        const rows = await db
          .select(rowColumns)
          .from(conversations)
          .where(lte(conversations.deletedAt, before))
          .orderBy(asc(conversations.deletedAt), asc(conversations.id))
          .limit(limit)
        return ok(rows.map(toConversation))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async firstTrashedAt() {
      try {
        const [row] = await db
          .select({ at: conversations.deletedAt })
          .from(conversations)
          .where(isNotNull(conversations.deletedAt))
          .orderBy(asc(conversations.deletedAt))
          .limit(1)
        return ok(row?.at ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async erase(ids) {
      if (ids.length === 0) return ok(undefined)
      const list = [...ids]
      return withIndex(async (tx, index) => {
        const timers = await tx
          .delete(agentTimers)
          .where(inArray(agentTimers.agentId, list))
          .returning()
        const checks = await tx
          .delete(agentChecks)
          .where(inArray(agentChecks.agentId, list))
          .returning()
        const erased = (
          await tx
            .delete(conversations)
            .where(inArray(conversations.id, list))
            .returning(rowColumns)
        ).map(toConversation)
        // What else is of these rooms goes with them.
        await tx.delete(rooms).where(inArray(rooms.id, list))
        for (const conversation of erased)
          for (const entry of [...indexChanges(conversation), ...sheetChanges(conversation)])
            await index(entry.stream, { key: entry.change.key, value: null })
        for (const { stream, change } of [
          ...timersErased(timers, erased),
          ...checksErased(checks, erased),
        ])
          await index(stream, change)
      })
    },
    async askedBy(personId) {
      try {
        const timers = await db
          .select()
          .from(agentTimers)
          .where(and(eq(agentTimers.askedBy, personId), planned))
        const checks = await db
          .select()
          .from(agentChecks)
          .where(and(eq(agentChecks.askedBy, personId), goesOn))
        return ok({ timers: timers.map(toTimer), checks: checks.map(toCheck) })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forgetPerson(personId) {
      try {
        await db.transaction(async (tx) => {
          await tx.delete(agentPersonSettings).where(eq(agentPersonSettings.personId, personId))
          await tx
            .delete(agentHeldNotifications)
            .where(eq(agentHeldNotifications.personId, personId))
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async memory(agentId) {
      try {
        const [row] = await db
          .select({ memory: conversations.memory })
          .from(conversations)
          .where(eq(conversations.id, agentId))
        return ok(row?.memory ?? '')
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setMemory(agentId, text) {
      try {
        await db.update(conversations).set({ memory: text }).where(eq(conversations.id, agentId))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async enqueue(agentId, wake, at) {
      try {
        return ok(await db.transaction((tx) => enqueueIn(tx, agentId, wake, at)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async queued(agentId) {
      try {
        const rows = await db
          .select()
          .from(agentQueue)
          .where(eq(agentQueue.agentId, agentId))
          .orderBy(asc(agentQueue.seq))

        return ok(rows.map(toQueuedWake))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dequeue(agentId, seq) {
      try {
        await db
          .delete(agentQueue)
          .where(and(eq(agentQueue.agentId, agentId), eq(agentQueue.seq, seq)))

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentsWithQueue() {
      try {
        const rows = await db
          .selectDistinct({ agentId: agentQueue.agentId })
          .from(agentQueue)
          .orderBy(asc(agentQueue.agentId))

        return ok(rows.map((r) => r.agentId))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async claim(agentId, holder, now, until) {
      try {
        const [row] = await db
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

        if (row !== undefined) return ok(undefined)
        const [current] = await db
          .select({ holder: conversations.claimHolder })
          .from(conversations)
          .where(eq(conversations.id, agentId))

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
          const rows = await db
            .select({ id: conversations.id })
            .from(conversations)
            .where(and(inArray(conversations.id, some), gt(conversations.claimUntil, now)))
          running.push(...rows.map(({ id }) => id))
        }
        return ok(running)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async release(agentId, holder) {
      try {
        await db
          .update(conversations)
          .set({ claimHolder: null, claimUntil: null })
          .where(and(eq(conversations.id, agentId), eq(conversations.claimHolder, holder)))

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async requestStop(agentId, by) {
      try {
        await db
          .update(conversations)
          .set({ stopRequested: true, stopBy: stopByColumn(by) })
          .where(eq(conversations.id, agentId))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async stopAsked(agentId) {
      try {
        const [row] = await db
          .select({ by: conversations.stopBy })
          .from(conversations)
          .where(and(eq(conversations.id, agentId), eq(conversations.stopRequested, true)))

        return ok(row === undefined ? null : stopperOf(row.by))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeStop(agentId) {
      try {
        const [asked] = await db
          .select({ by: conversations.stopBy })
          .from(conversations)
          .where(and(eq(conversations.id, agentId), eq(conversations.stopRequested, true)))
        if (asked === undefined) return ok(null)
        await db
          .update(conversations)
          .set({ stopRequested: false, stopBy: null })
          .where(eq(conversations.id, agentId))

        return ok(stopperOf(asked.by))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async setTimer(timer) {
      const { setBy, askedBy, note, nextAt, everyMs, movedFrom } = timer
      return withTimers(timer.agentId, async (tx, entry) => {
        await tx
          .insert(agentTimers)
          .values(timer)
          .onConflictDoUpdate({
            target: [agentTimers.agentId, agentTimers.id],
            set: { setBy, askedBy, note, nextAt, everyMs, movedFrom, cancelledAt: null },
          })
        await entry(timer, true)
      })
    },
    async cancelTimer(agentId, timerId, at, keptSince) {
      return withTimers(agentId, async (tx, entry) => {
        await tx
          .delete(agentTimers)
          .where(and(eq(agentTimers.agentId, agentId), lt(agentTimers.cancelledAt, keptSince)))
        const [row] = await tx
          .update(agentTimers)
          .set({ cancelledAt: at })
          .where(and(eq(agentTimers.agentId, agentId), eq(agentTimers.id, timerId), planned))
          .returning()
        if (row === undefined) return false
        await entry(toTimer(row), false)
        return true
      })
    },
    async restoreTimer(agentId, timerId, since) {
      return withTimers(agentId, async (tx, entry) => {
        const [row] = await tx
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
        if (row === undefined) return null
        const timer = toTimer(row)
        await entry(timer, true)
        return timer
      })
    },
    async moveTimer(timer, { nextAt, movedFrom }) {
      return withTimers(timer.agentId, async (tx, entry) => {
        const [row] = await tx
          .update(agentTimers)
          .set({ nextAt, movedFrom })
          .where(stillWaits(timer))
          .returning()
        if (row === undefined) return false
        await entry(toTimer(row), true)
        return true
      })
    },
    async timersOf(agentId) {
      try {
        const rows = await db
          .select()
          .from(agentTimers)
          .where(and(eq(agentTimers.agentId, agentId), planned))
          .orderBy(asc(agentTimers.nextAt), asc(agentTimers.id))

        return ok(rows.map(toTimer))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dueTimers(now, limit, waiting) {
      try {
        const rows = await db
          .select()
          .from(agentTimers)
          .where(and(lte(agentTimers.nextAt, now), planned, notTrashed(db), notWaiting(waiting)))
          .orderBy(asc(agentTimers.nextAt), asc(agentTimers.agentId), asc(agentTimers.id))
          .limit(limit)

        return ok(rows.map(toTimer))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextTimerAt(waiting) {
      try {
        const [row] = await db
          .select({ nextAt: agentTimers.nextAt })
          .from(agentTimers)
          .where(and(planned, notTrashed(db), notWaiting(waiting)))
          .orderBy(asc(agentTimers.nextAt))
          .limit(1)

        return ok(row?.nextAt ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async fireTimer(timer, next, wake, at) {
      return withTimers(timer.agentId, async (tx, entry) => {
        const still = stillWaits(timer)
        const moved =
          next === null
            ? await tx.delete(agentTimers).where(still).returning()
            : await tx
                .update(agentTimers)
                .set({ nextAt: next, movedFrom: null })
                .where(still)
                .returning()
        const [row] = moved
        if (row === undefined) return false
        // The conversation is locked before the index, as every other change locks them.
        await enqueueIn(tx, timer.agentId, wake, at)
        await entry(toTimer(row), next !== null)
        return true
      })
    },

    async addCheck(check, most) {
      return withChecks(check.agentId, async (tx, entry) => {
        if ((await checksCounted(tx, check.agentId)) >= most) return false
        const added = await tx
          .insert(agentChecks)
          .values(checkRow(check))
          .onConflictDoNothing()
          .returning({ id: agentChecks.id })
        if (added.length === 0) return false
        await entry(check, true)
        return true
      })
    },
    async check(agentId, checkId) {
      try {
        const [row] = await db.select().from(agentChecks).where(theCheck(agentId, checkId))
        return ok(row ? toCheck(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async checksOf(agentId) {
      try {
        const rows = await db
          .select()
          .from(agentChecks)
          .where(and(eq(agentChecks.agentId, agentId), goesOn))
          .orderBy(asc(agentChecks.createdAt), asc(agentChecks.id))
        return ok(rows.map(toCheck))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async cancelCheck(agentId, checkId, at) {
      return withChecks(agentId, async (tx, entry) => {
        const [row] = await tx
          .select()
          .from(agentChecks)
          .where(theCheck(agentId, checkId))
          .for('update')
        if (row === undefined) return false
        const same = and(eq(agentChecks.agentId, agentId), eq(agentChecks.id, checkId))
        if (at === null) await tx.delete(agentChecks).where(same)
        else await tx.update(agentChecks).set(ended(row, at)).where(same)
        await entry(toCheck(row), false)
        return true
      })
    },
    async restoreCheck(agentId, checkId, since, most) {
      const ofIt = and(
        eq(agentChecks.agentId, agentId),
        eq(agentChecks.id, checkId),
        gte(agentChecks.cancelledAt, since),
      )
      return withChecks(agentId, async (tx, entry) => {
        // Counted first, which has two put back at once wait for each other.
        const full = (await checksCounted(tx, agentId)) >= most
        const [kept] = await tx.select({ id: agentChecks.id }).from(agentChecks).where(ofIt)
        if (kept === undefined) return null
        if (full) return 'full'
        const [row] = await tx
          .update(agentChecks)
          .set({ cancelledAt: null })
          .where(ofIt)
          .returning()
        if (row === undefined) return null
        const check = toCheck(row)
        await entry(check, true)
        return check
      })
    },
    async endedChecks(of) {
      try {
        const rows = await db
          .select({ agentId: agentChecks.agentId, id: agentChecks.id })
          .from(agentChecks)
          .where(
            'agentId' in of
              ? and(eq(agentChecks.agentId, of.agentId), isNotNull(agentChecks.cancelledAt))
              : lt(agentChecks.cancelledAt, of.before),
          )
        return ok(rows)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async eraseEndedChecks(before) {
      try {
        await db.delete(agentChecks).where(lt(agentChecks.cancelledAt, before))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dueChecks(now, limit, waiting) {
      try {
        const rows = await db
          .select()
          .from(agentChecks)
          .where(
            and(lte(agentChecks.nextAt, now), goesOn, checkAwake(db), checkNotWaiting(waiting)),
          )
          .orderBy(asc(agentChecks.nextAt), asc(agentChecks.agentId), asc(agentChecks.id))
          .limit(limit)
        return ok(rows.map(toCheck))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextCheckAt(waiting) {
      try {
        const [row] = await db
          .select({ nextAt: agentChecks.nextAt })
          .from(agentChecks)
          .where(
            and(isNotNull(agentChecks.nextAt), goesOn, checkAwake(db), checkNotWaiting(waiting)),
          )
          .orderBy(asc(agentChecks.nextAt))
          .limit(1)
        return ok(row?.nextAt ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async moveCheck(check, change, wake) {
      return withChecks(check.agentId, async (tx, entry) => {
        const [row] = await tx
          .update(agentChecks)
          .set({ ...checkColumns(change), version: check.version + 1 })
          .where(and(theCheck(check.agentId, check.id), eq(agentChecks.version, check.version)))
          .returning()
        if (row === undefined) return null
        if (wake !== undefined) await enqueueIn(tx, check.agentId, wake.wake, wake.at)
        const moved = toCheck(row)
        if (entryChanged(check, moved)) await entry(moved, true)
        return moved
      })
    },

    async notificationSettings(personId) {
      try {
        return ok(toSettings((await settingsRow(personId))?.notifications))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setNotificationSettings(personId, change) {
      try {
        await db.transaction(async (tx) => {
          // The row exists before it is held, so that two first changes wait for each other too.
          await tx
            .insert(agentPersonSettings)
            .values({ personId, notifications: null, rules: null })
            .onConflictDoNothing()
          const [row] = await tx
            .select({ notifications: agentPersonSettings.notifications })
            .from(agentPersonSettings)
            .where(eq(agentPersonSettings.personId, personId))
            .for('update')
          const notifications = JSON.stringify(
            typeof change === 'function' ? change(toSettings(row?.notifications)) : change,
          )
          await tx
            .update(agentPersonSettings)
            .set({ notifications })
            .where(eq(agentPersonSettings.personId, personId))
        })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async holdNotification(notification) {
      try {
        await db.insert(agentHeldNotifications).values(keptRow(notification)).onConflictDoNothing()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async dueNotifications(now) {
      try {
        const rows = await db
          .select()
          .from(agentHeldNotifications)
          .where(and(isNull(agentHeldNotifications.sentAt), lte(agentHeldNotifications.until, now)))
          .orderBy(asc(agentHeldNotifications.until), asc(agentHeldNotifications.id))
        return ok(rows.map(toKept))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextNotificationAt() {
      try {
        const rows = await db
          .select({ until: agentHeldNotifications.until })
          .from(agentHeldNotifications)
          .where(isNull(agentHeldNotifications.sentAt))
          .orderBy(asc(agentHeldNotifications.until))
          .limit(1)
        return ok(rows[0]?.until ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async postponeNotification(id, until) {
      try {
        await db
          .update(agentHeldNotifications)
          .set({ until })
          .where(and(eq(agentHeldNotifications.id, id), isNull(agentHeldNotifications.sentAt)))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeNotification(id, at) {
      try {
        const rows = await db
          .update(agentHeldNotifications)
          .set({ sentAt: at })
          .where(and(eq(agentHeldNotifications.id, id), isNull(agentHeldNotifications.sentAt)))
          .returning({ id: agentHeldNotifications.id })
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async sentNotifications(personId) {
      try {
        const rows = await db
          .select()
          .from(agentHeldNotifications)
          .where(
            and(
              eq(agentHeldNotifications.personId, personId),
              isNotNull(agentHeldNotifications.sentAt),
            ),
          )
          .orderBy(asc(agentHeldNotifications.sentAt), asc(agentHeldNotifications.id))
        return ok(rows.map(toKept))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async releaseNotification(id) {
      try {
        const rows = await db
          .delete(agentHeldNotifications)
          .where(eq(agentHeldNotifications.id, id))
          .returning({ id: agentHeldNotifications.id })
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async embeddings(conversationId, source) {
      try {
        const rows = await db
          .select({ itemId: agentEmbeddings.itemId, vector: agentEmbeddings.vector })
          .from(agentEmbeddings)
          .where(
            and(
              eq(agentEmbeddings.conversationId, conversationId),
              eq(agentEmbeddings.source, source),
            ),
          )
        return ok(new Map(rows.map((r) => [r.itemId, JSON.parse(r.vector) as number[]])))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putEmbeddings(conversationId, source, vectors) {
      try {
        if (vectors.size === 0) return ok(undefined)
        await db
          .insert(agentEmbeddings)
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

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
