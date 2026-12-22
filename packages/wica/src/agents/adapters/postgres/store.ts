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
  notInArray,
  or,
  sql,
} from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn } from '../../../sync/port.ts'
import type { AgentStore, Conversation, StorageUnavailable, Wake } from '../../port.ts'
import {
  changedColumns,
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

type Tx = PostgresDatabase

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

/** The conversation `id` and the sub-agents under it, the conversation first. */
async function treeOf(tx: Tx, id: string): Promise<Conversation[]> {
  const root = await conversationRow(tx, id)
  if (root === undefined) return []
  const tree = [toConversation(root)]
  for (let i = 0; i < tree.length; i++) {
    const children = await tx
      .select(rowColumns)
      .from(conversations)
      .where(eq(conversations.parentId, (tree[i] as Conversation).id))
      .orderBy(asc(conversations.createdAt), asc(conversations.id))
    tree.push(...children.map(toConversation))
  }
  return tree
}

const conversationRow = async (tx: Tx, id: string) => {
  const [row] = await tx.select(rowColumns).from(conversations).where(eq(conversations.id, id))
  return row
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

  return {
    async createConversation(conversation) {
      return withIndex(async (tx, index) => {
        await tx.insert(conversations).values(newConversationRow(conversation))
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
    async childrenOf(parentId) {
      try {
        const rows = await db
          .select(rowColumns)
          .from(conversations)
          .where(eq(conversations.parentId, parentId))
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
        const after = toConversation({ ...row, ...columns })
        for (const entry of indexChanges(after)) await index(entry.stream, entry.change)
        return after
      })
      if (!result.ok) return result
      return result.value === null
        ? fail({ _tag: 'UnknownConversation', conversationId: id })
        : ok(result.value)
    },
    async giveConversations(from, to) {
      return withIndex(async (tx, index) => {
        const given = await tx
          .update(conversations)
          .set({ owner: to })
          .where(and(eq(conversations.owner, from), isNull(conversations.agent)))
          .returning(rowColumns)
        for (const row of given) {
          const after = toConversation(row)
          for (const entry of indexChanges(after, { ...after, owner: from }))
            await index(entry.stream, entry.change)
        }
        return given.length
      })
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
        // The root's row is locked first, so two requests move the same tree one after the other.
        await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.id, id))
          .for('update')
        const tree = await treeOf(tx, id)
        const [root] = tree
        if (root === undefined) return null
        // Going in, the ones already in the trash keep their date; coming out, only the ones
        // that went in with the conversation come out.
        const moved = tree.filter((c) =>
          at === null
            ? c.deletedAt !== null && c.deletedAt.getTime() === root.deletedAt?.getTime()
            : c.deletedAt === null,
        )
        if (moved.length > 0)
          await tx
            .update(conversations)
            .set({ deletedAt: at })
            .where(
              inArray(
                conversations.id,
                moved.map((c) => c.id),
              ),
            )
        for (const conversation of moved)
          for (const entry of indexChanges({ ...conversation, deletedAt: at }))
            await index(entry.stream, entry.change)
        return moved.includes(root) ? { ...root, deletedAt: at } : root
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
        const erased = (
          await tx
            .delete(conversations)
            .where(inArray(conversations.id, list))
            .returning(rowColumns)
        ).map(toConversation)
        await tx.delete(agentQueue).where(inArray(agentQueue.agentId, list))
        await tx.delete(agentTimers).where(inArray(agentTimers.agentId, list))
        await tx.delete(agentHeldNotifications).where(inArray(agentHeldNotifications.agentId, list))
        await tx
          .delete(agentLineageQuestions)
          .where(
            or(
              inArray(agentLineageQuestions.asker, list),
              inArray(agentLineageQuestions.addressee, list),
            ),
          )
        await tx
          .delete(agentLineageResults)
          .where(inArray(agentLineageResults.conversationId, list))
        await tx.delete(agentLineageBudgets).where(inArray(agentLineageBudgets.tree, list))
        await tx.delete(agentLineageCharges).where(inArray(agentLineageCharges.tree, list))
        await tx.delete(agentEmbeddings).where(inArray(agentEmbeddings.conversationId, list))
        await tx
          .delete(agentJournals)
          .where(inArray(agentJournals.conversationId, journalHeads(list, erased)))
        for (const conversation of erased)
          for (const entry of indexChanges(conversation))
            await index(entry.stream, { key: entry.change.key, value: null })
      })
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
      try {
        const { setBy, note, nextAt, everyMs } = timer
        await db
          .insert(agentTimers)
          .values(timer)
          .onConflictDoUpdate({
            target: [agentTimers.agentId, agentTimers.id],
            set: { setBy, note, nextAt, everyMs },
          })

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async cancelTimer(agentId, timerId) {
      try {
        const rows = await db
          .delete(agentTimers)
          .where(and(eq(agentTimers.agentId, agentId), eq(agentTimers.id, timerId)))
          .returning({ id: agentTimers.id })
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async timersOf(agentId) {
      try {
        const rows = await db
          .select()
          .from(agentTimers)
          .where(eq(agentTimers.agentId, agentId))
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
          .where(and(lte(agentTimers.nextAt, now), notTrashed(db), notWaiting(waiting)))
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
          .where(and(notTrashed(db), notWaiting(waiting)))
          .orderBy(asc(agentTimers.nextAt))
          .limit(1)

        return ok(row?.nextAt ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async fireTimer(timer, next, wake, at) {
      try {
        const fired = await db.transaction(async (tx) => {
          const still = and(
            eq(agentTimers.agentId, timer.agentId),
            eq(agentTimers.id, timer.id),
            eq(agentTimers.nextAt, timer.nextAt),
          )
          const moved =
            next === null
              ? await tx.delete(agentTimers).where(still).returning({ id: agentTimers.id })
              : await tx
                  .update(agentTimers)
                  .set({ nextAt: next })
                  .where(still)
                  .returning({ id: agentTimers.id })
          if (moved.length === 0) return false
          await enqueueIn(tx, timer.agentId, wake, at)
          return true
        })
        return ok(fired)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async notificationSettings(personId) {
      try {
        return ok(toSettings((await settingsRow(personId))?.notifications))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setNotificationSettings(personId, settings) {
      try {
        const notifications = JSON.stringify(settings)
        await db
          .insert(agentPersonSettings)
          .values({ personId, notifications, rules: null })
          .onConflictDoUpdate({ target: agentPersonSettings.personId, set: { notifications } })

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async holdNotification(notification) {
      try {
        await db.insert(agentHeldNotifications).values(notification).onConflictDoNothing()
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
          .where(lte(agentHeldNotifications.until, now))
          .orderBy(asc(agentHeldNotifications.until), asc(agentHeldNotifications.id))

        return ok(rows.map(toHeld))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async releaseNotification(id) {
      try {
        await db.delete(agentHeldNotifications).where(eq(agentHeldNotifications.id, id))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async permissionRules(personId) {
      try {
        return ok(toRules((await settingsRow(personId))?.rules))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setPermissionRules(personId, rules) {
      try {
        const text = JSON.stringify(rules)
        await db
          .insert(agentPersonSettings)
          .values({ personId, notifications: null, rules: text })
          .onConflictDoUpdate({ target: agentPersonSettings.personId, set: { rules: text } })

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async lineageSpent(tree) {
      try {
        const [row] = await db
          .select({ spent: agentLineageBudgets.spent })
          .from(agentLineageBudgets)
          .where(eq(agentLineageBudgets.tree, tree))

        return ok(row?.spent ?? 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async spendLineage(tree, key, budget) {
      try {
        // A refusal rolls back the charge, so that the key stays uncharged.
        const refused = Symbol('refused')
        return ok(
          await db
            .transaction(async (tx) => {
              const [charged] = await tx
                .insert(agentLineageCharges)
                .values({ tree, key })
                .onConflictDoNothing()
                .returning({ key: agentLineageCharges.key })
              if (charged === undefined) return true
              const [row] =
                budget < 1
                  ? []
                  : await tx
                      .insert(agentLineageBudgets)
                      .values({ tree, spent: 1 })
                      .onConflictDoUpdate({
                        target: agentLineageBudgets.tree,
                        set: { spent: sql`${agentLineageBudgets.spent} + 1` },
                        setWhere: sql`${agentLineageBudgets.spent} < ${budget}`,
                      })
                      .returning({ spent: agentLineageBudgets.spent })
              if (row === undefined) throw refused
              return true
            })
            .catch((error: unknown) => {
              if (error === refused) return false
              throw error
            }),
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async openQuestion(question) {
      try {
        await db.insert(agentLineageQuestions).values(question).onConflictDoNothing()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async closeQuestion(asker, callId) {
      try {
        const [row] = await db
          .delete(agentLineageQuestions)
          .where(
            and(eq(agentLineageQuestions.asker, asker), eq(agentLineageQuestions.callId, callId)),
          )
          .returning()

        return ok(row ? toQuestion(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async questionsOf(conversationId) {
      try {
        const rows = await db
          .select()
          .from(agentLineageQuestions)
          .where(
            or(
              eq(agentLineageQuestions.asker, conversationId),
              eq(agentLineageQuestions.addressee, conversationId),
            ),
          )
          .orderBy(asc(agentLineageQuestions.asker), asc(agentLineageQuestions.callId))
        return ok(rows.map(toQuestion))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async lineageResult(conversationId, callId) {
      try {
        const [row] = await db
          .select({ result: agentLineageResults.result })
          .from(agentLineageResults)
          .where(
            and(
              eq(agentLineageResults.conversationId, conversationId),
              eq(agentLineageResults.callId, callId),
            ),
          )

        return ok(row ? toResult(row.result) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async keepLineageResult(conversationId, callId, result) {
      try {
        await db
          .insert(agentLineageResults)
          .values({ conversationId, callId, result: JSON.stringify(result) })
          .onConflictDoNothing()

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async embeddings(conversationId) {
      try {
        const rows = await db
          .select({ itemId: agentEmbeddings.itemId, vector: agentEmbeddings.vector })
          .from(agentEmbeddings)
          .where(eq(agentEmbeddings.conversationId, conversationId))

        return ok(new Map(rows.map((r) => [r.itemId, JSON.parse(r.vector) as number[]])))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putEmbeddings(conversationId, vectors) {
      try {
        if (vectors.size === 0) return ok(undefined)
        await db
          .insert(agentEmbeddings)
          .values(
            [...vectors].map(([itemId, vector]) => ({
              conversationId,
              itemId,
              vector: JSON.stringify(vector),
            })),
          )
          .onConflictDoNothing()

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
