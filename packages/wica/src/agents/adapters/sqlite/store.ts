import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { SqliteSyncDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn, SyncStorageFailure } from '../../../sync/port.ts'
import type { AgentStore, Conversation, StorageUnavailable, Wake } from '../../port.ts'
import {
  changedColumns,
  conversationColumns,
  encodeWake,
  indexChanges,
  journalHeads,
  likePattern,
  newConversationRow,
  toConversation,
  toHeld,
  toQuestion,
  toQueuedWake,
  toResult,
  toRules,
  toSettings,
  toTimer,
  stopByColumn,
  stopperOf,
  titleWords,
} from '../rows.ts'
import {
  agentEmbeddings,
  agentHeldNotifications,
  agentJournals,
  agentLineageBudgets,
  agentLineageCharges,
  agentLineageQuestions,
  agentLineageResults,
  agentPersonSettings,
  agentQueue,
  conversations,
  agentTimers,
} from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

type Tx = SqliteSyncDatabase

/** The columns that hold the conversation itself, without its queue, claim and memory. */
const rowColumns = {
  id: conversations.id,
  owner: conversations.owner,
  organizationId: conversations.organizationId,
  agent: conversations.agent,
  parentId: conversations.parentId,
  title: conversations.title,
  instructions: conversations.instructions,
  model: conversations.model,
  toolMode: conversations.toolMode,
  stopped: conversations.stopped,
  webhookToken: conversations.webhookToken,
  rewrites: conversations.rewrites,
  connectors: conversations.connectors,
  machines: conversations.machines,
  skills: conversations.skills,
  models: conversations.models,
  temporaryGrants: conversations.temporaryGrants,
  rules: conversations.rules,
  toolsChanged: conversations.toolsChanged,
  createdAt: conversations.createdAt,
  deletedAt: conversations.deletedAt,
}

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

const conversationRow = (tx: Tx, id: string) =>
  tx.select(rowColumns).from(conversations).where(eq(conversations.id, id)).get()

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

/** The conversation `id` and the sub-agents under it, the conversation first. */
function treeOf(tx: Tx, id: string): Conversation[] {
  const root = conversationRow(tx, id)
  if (root === undefined) return []
  const tree = [toConversation(root)]
  for (let i = 0; i < tree.length; i++) {
    const children = tx
      .select(rowColumns)
      .from(conversations)
      .where(eq(conversations.parentId, (tree[i] as Conversation).id))
      .orderBy(asc(conversations.createdAt), asc(conversations.id))
      .all()
    tree.push(...children.map(toConversation))
  }
  return tree
}

/**
 * The conversations' storage on SQLite with a synchronous driver, which Durable Objects and bun:sqlite
 * give. A change to a conversation and its change to the index stream run in one transaction.
 * `changed` wakes the readers of the streams a transaction changed, once it committed.
 */
export function sqliteAgentStore(
  db: SqliteSyncDatabase,
  logOn: SyncLogOn<SqliteSyncDatabase>,
  changed: (stream: string) => Promise<void> = async () => {},
): AgentStore {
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

  return {
    async createConversation(conversation) {
      return withIndex(
        (tx, index) => {
          tx.insert(conversations).values(newConversationRow(conversation)).run()
          for (const entry of indexChanges(conversation)) index(entry.stream, entry.change)
          return conversation
        },
        () => db.delete(conversations).where(eq(conversations.id, conversation.id)).run(),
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
    async childrenOf(parentId) {
      try {
        const rows = db
          .select(rowColumns)
          .from(conversations)
          .where(eq(conversations.parentId, parentId))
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
          const columns = changedColumns(change)
          if (Object.keys(columns).length > 0) {
            tx.update(conversations).set(columns).where(eq(conversations.id, id)).run()
          }
          const after = toConversation({ ...row, ...columns })
          for (const entry of indexChanges(after)) index(entry.stream, entry.change)
          return after
        },
        () => {
          if (before)
            db.update(conversations)
              .set(conversationColumns(before))
              .where(eq(conversations.id, id))
              .run()
        },
      )
      if (!result.ok) return result
      return result.value === null
        ? fail({ _tag: 'UnknownConversation', conversationId: id })
        : ok(result.value)
    },
    async giveConversations(from, to) {
      let ids: string[] = []
      return withIndex(
        (tx, index) => {
          const given = tx
            .update(conversations)
            .set({ owner: to })
            .where(and(eq(conversations.owner, from), isNull(conversations.agent)))
            .returning(rowColumns)
            .all()
          ids = given.map((row) => row.id)
          for (const row of given) {
            const after = toConversation(row)
            for (const entry of indexChanges(after, { ...after, owner: from }))
              index(entry.stream, entry.change)
          }
          return given.length
        },
        () => {
          if (ids.length > 0)
            db.update(conversations)
              .set({ owner: from })
              .where(inArray(conversations.id, ids))
              .run()
        },
      )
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
      let before: Conversation[] = []
      const result = await withIndex(
        (tx, index) => {
          const tree = treeOf(tx, id)
          const [root] = tree
          if (root === undefined) return null
          // Going in, the ones already in the trash keep their date; coming out, only the ones
          // that went in with the conversation come out.
          const moved = tree.filter((c) =>
            at === null
              ? c.deletedAt !== null && c.deletedAt.getTime() === root.deletedAt?.getTime()
              : c.deletedAt === null,
          )
          before = moved
          if (moved.length > 0)
            tx.update(conversations)
              .set({ deletedAt: at })
              .where(
                inArray(
                  conversations.id,
                  moved.map((c) => c.id),
                ),
              )
              .run()
          for (const conversation of moved)
            for (const entry of indexChanges({ ...conversation, deletedAt: at }))
              index(entry.stream, entry.change)
          return moved.includes(root) ? { ...root, deletedAt: at } : root
        },
        () => {
          for (const conversation of before)
            db.update(conversations)
              .set({ deletedAt: conversation.deletedAt })
              .where(eq(conversations.id, conversation.id))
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
          const erased = tx
            .delete(conversations)
            .where(inArray(conversations.id, list))
            .returning(rowColumns)
            .all()
            .map(toConversation)
          tx.delete(agentQueue).where(inArray(agentQueue.agentId, list)).run()
          tx.delete(agentTimers).where(inArray(agentTimers.agentId, list)).run()
          tx.delete(agentHeldNotifications)
            .where(inArray(agentHeldNotifications.agentId, list))
            .run()
          tx.delete(agentLineageQuestions)
            .where(
              or(
                inArray(agentLineageQuestions.asker, list),
                inArray(agentLineageQuestions.addressee, list),
              ),
            )
            .run()
          tx.delete(agentLineageResults)
            .where(inArray(agentLineageResults.conversationId, list))
            .run()
          tx.delete(agentLineageBudgets).where(inArray(agentLineageBudgets.tree, list)).run()
          tx.delete(agentLineageCharges).where(inArray(agentLineageCharges.tree, list)).run()
          tx.delete(agentEmbeddings).where(inArray(agentEmbeddings.conversationId, list)).run()
          tx.delete(agentJournals)
            .where(inArray(agentJournals.conversationId, journalHeads(list, erased)))
            .run()
          for (const conversation of erased)
            for (const entry of indexChanges(conversation))
              index(entry.stream, { key: entry.change.key, value: null })
        },
        () => {},
      )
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
      try {
        const { setBy, note, nextAt, everyMs } = timer
        db.insert(agentTimers)
          .values(timer)
          .onConflictDoUpdate({
            target: [agentTimers.agentId, agentTimers.id],
            set: { setBy, note, nextAt, everyMs },
          })
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async cancelTimer(agentId, timerId) {
      try {
        const rows = db
          .delete(agentTimers)
          .where(and(eq(agentTimers.agentId, agentId), eq(agentTimers.id, timerId)))
          .returning({ id: agentTimers.id })
          .all()
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async timersOf(agentId) {
      try {
        const rows = db
          .select()
          .from(agentTimers)
          .where(eq(agentTimers.agentId, agentId))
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
          .where(and(lte(agentTimers.nextAt, now), notTrashed(db), notWaiting(waiting)))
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
          .where(and(notTrashed(db), notWaiting(waiting)))
          .orderBy(asc(agentTimers.nextAt))
          .limit(1)
          .get()
        return ok(row?.nextAt ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async fireTimer(timer, next, wake, at) {
      try {
        const fired = db.transaction((tx) => {
          const still = and(
            eq(agentTimers.agentId, timer.agentId),
            eq(agentTimers.id, timer.id),
            eq(agentTimers.nextAt, timer.nextAt),
          )
          const moved =
            next === null
              ? tx.delete(agentTimers).where(still).returning({ id: agentTimers.id }).all()
              : tx
                  .update(agentTimers)
                  .set({ nextAt: next })
                  .where(still)
                  .returning({ id: agentTimers.id })
                  .all()
          if (moved.length === 0) return false
          enqueueIn(tx, timer.agentId, wake, at)
          return true
        })
        return ok(fired)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async notificationSettings(personId) {
      try {
        return ok(toSettings(settingsRow(personId)?.notifications))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setNotificationSettings(personId, settings) {
      try {
        const notifications = JSON.stringify(settings)
        db.insert(agentPersonSettings)
          .values({ personId, notifications, rules: null })
          .onConflictDoUpdate({ target: agentPersonSettings.personId, set: { notifications } })
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async holdNotification(notification) {
      try {
        db.insert(agentHeldNotifications).values(notification).onConflictDoNothing().run()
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
          .where(lte(agentHeldNotifications.until, now))
          .orderBy(asc(agentHeldNotifications.until), asc(agentHeldNotifications.id))
          .all()
        return ok(rows.map(toHeld))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async releaseNotification(id) {
      try {
        db.delete(agentHeldNotifications).where(eq(agentHeldNotifications.id, id)).run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async permissionRules(personId) {
      try {
        return ok(toRules(settingsRow(personId)?.rules))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setPermissionRules(personId, rules) {
      try {
        const text = JSON.stringify(rules)
        db.insert(agentPersonSettings)
          .values({ personId, notifications: null, rules: text })
          .onConflictDoUpdate({ target: agentPersonSettings.personId, set: { rules: text } })
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async lineageSpent(tree) {
      try {
        const row = db
          .select({ spent: agentLineageBudgets.spent })
          .from(agentLineageBudgets)
          .where(eq(agentLineageBudgets.tree, tree))
          .get()
        return ok(row?.spent ?? 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async spendLineage(tree, key, budget) {
      try {
        return ok(
          db.transaction((tx) => {
            const charged = tx
              .select({ key: agentLineageCharges.key })
              .from(agentLineageCharges)
              .where(and(eq(agentLineageCharges.tree, tree), eq(agentLineageCharges.key, key)))
              .get()
            if (charged !== undefined) return true
            if (budget < 1) return false
            const row = tx
              .insert(agentLineageBudgets)
              .values({ tree, spent: 1 })
              .onConflictDoUpdate({
                target: agentLineageBudgets.tree,
                set: { spent: sql`${agentLineageBudgets.spent} + 1` },
                setWhere: sql`${agentLineageBudgets.spent} < ${budget}`,
              })
              .returning({ spent: agentLineageBudgets.spent })
              .get()
            if (row === undefined) return false
            tx.insert(agentLineageCharges).values({ tree, key }).run()
            return true
          }),
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async openQuestion(question) {
      try {
        db.insert(agentLineageQuestions).values(question).onConflictDoNothing().run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async closeQuestion(asker, callId) {
      try {
        const row = db
          .delete(agentLineageQuestions)
          .where(
            and(eq(agentLineageQuestions.asker, asker), eq(agentLineageQuestions.callId, callId)),
          )
          .returning()
          .get()
        return ok(row ? toQuestion(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async questionsOf(conversationId) {
      try {
        const rows = db
          .select()
          .from(agentLineageQuestions)
          .where(
            or(
              eq(agentLineageQuestions.asker, conversationId),
              eq(agentLineageQuestions.addressee, conversationId),
            ),
          )
          .orderBy(asc(agentLineageQuestions.asker), asc(agentLineageQuestions.callId))
          .all()
        return ok(rows.map(toQuestion))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async lineageResult(conversationId, callId) {
      try {
        const row = db
          .select({ result: agentLineageResults.result })
          .from(agentLineageResults)
          .where(
            and(
              eq(agentLineageResults.conversationId, conversationId),
              eq(agentLineageResults.callId, callId),
            ),
          )
          .get()
        return ok(row ? toResult(row.result) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async keepLineageResult(conversationId, callId, result) {
      try {
        db.insert(agentLineageResults)
          .values({ conversationId, callId, result: JSON.stringify(result) })
          .onConflictDoNothing()
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async embeddings(conversationId) {
      try {
        const rows = db
          .select({ itemId: agentEmbeddings.itemId, vector: agentEmbeddings.vector })
          .from(agentEmbeddings)
          .where(eq(agentEmbeddings.conversationId, conversationId))
          .all()
        return ok(new Map(rows.map((r) => [r.itemId, JSON.parse(r.vector) as number[]])))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putEmbeddings(conversationId, vectors) {
      try {
        if (vectors.size === 0) return ok(undefined)
        db.insert(agentEmbeddings)
          .values(
            [...vectors].map(([itemId, vector]) => ({
              conversationId,
              itemId,
              vector: JSON.stringify(vector),
            })),
          )
          .onConflictDoNothing()
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
