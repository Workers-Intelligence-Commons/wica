import { and, asc, desc, eq, isNull, lte, or, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { SqliteSyncDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn, SyncStorageFailure } from '../../../sync/port.ts'
import type { Agent, AgentStore, StorageUnavailable, Wake } from '../../port.ts'
import {
  changedColumns,
  encodeWake,
  indexChange,
  likePattern,
  newAgentRow,
  toAgent,
  toHeld,
  toQuestion,
  toQueuedWake,
  toResult,
  toRules,
  toSettings,
  toTimer,
  titleWords,
} from '../rows.ts'
import {
  agentEmbeddings,
  agentHeldNotifications,
  agentLineageBudgets,
  agentLineageCharges,
  agentLineageQuestions,
  agentLineageResults,
  agentPersonSettings,
  agentQueue,
  agents,
  agentTimers,
} from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable' as const, cause })

type Tx = SqliteSyncDatabase

const agentColumns = {
  id: agents.id,
  owner: agents.owner,
  organizationId: agents.organizationId,
  kind: agents.kind,
  parentId: agents.parentId,
  name: agents.name,
  instructions: agents.instructions,
  model: agents.model,
  toolMode: agents.toolMode,
  stopped: agents.stopped,
  webhookToken: agents.webhookToken,
  promotedTo: agents.promotedTo,
  createdAt: agents.createdAt,
}

const agentRow = (tx: Tx, id: string) =>
  tx.select(agentColumns).from(agents).where(eq(agents.id, id)).get()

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
    .update(agents)
    .set({ queueSeq: sql`${agents.queueSeq} + 1` })
    .where(eq(agents.id, agentId))
    .returning({ seq: agents.queueSeq })
    .get()
  if (counter === undefined) throw new Error(`no agent ${agentId}`)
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

/**
 * The agents' storage on SQLite with a synchronous driver, which Durable Objects and bun:sqlite
 * give. A change to an agent and its change to the index stream run in one transaction.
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
    async createAgent(agent) {
      return withIndex(
        (tx, index) => {
          tx.insert(agents).values(newAgentRow(agent)).run()
          const entry = indexChange(agent)
          if (entry) index(entry.stream, entry.change)
          return agent
        },
        () => db.delete(agents).where(eq(agents.id, agent.id)).run(),
      )
    },
    async agent(id) {
      try {
        const row = agentRow(db, id)
        return ok(row ? toAgent(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentsOf(owner, kind) {
      try {
        const rows = db
          .select(agentColumns)
          .from(agents)
          .where(and(eq(agents.owner, owner), eq(agents.kind, kind)))
          .orderBy(asc(agents.createdAt), asc(agents.id))
          .all()
        return ok(rows.map(toAgent))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async childrenOf(parentId) {
      try {
        const rows = db
          .select(agentColumns)
          .from(agents)
          .where(eq(agents.parentId, parentId))
          .orderBy(asc(agents.createdAt), asc(agents.id))
          .all()
        return ok(rows.map(toAgent))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async updateAgent(id, change) {
      let before: Agent | undefined
      const result = await withIndex(
        (tx, index) => {
          const row = agentRow(tx, id)
          if (row === undefined) return null
          before = toAgent(row)
          const columns = changedColumns(change)
          if (Object.keys(columns).length > 0) {
            tx.update(agents).set(columns).where(eq(agents.id, id)).run()
          }
          const after = { ...before, ...columns } as Agent
          const entry = indexChange(after)
          if (entry) index(entry.stream, entry.change)
          return after
        },
        () => {
          if (before) db.update(agents).set(before).where(eq(agents.id, id)).run()
        },
      )
      if (!result.ok) return result
      return result.value === null ? fail({ _tag: 'UnknownAgent', agentId: id }) : ok(result.value)
    },
    async claimPromotion(threadId, agentId) {
      try {
        const claimed = db
          .update(agents)
          .set({ promotedTo: agentId })
          .where(and(eq(agents.id, threadId), isNull(agents.promotedTo)))
          .returning({ id: agents.id })
          .all()
        return ok(claimed.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async giveThreads(from, to) {
      try {
        const given = db
          .update(agents)
          .set({ owner: to })
          .where(and(eq(agents.owner, from), eq(agents.kind, 'thread')))
          .returning({ id: agents.id })
          .all()
        return ok(given.length)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentByWebhook(token) {
      try {
        const row = db.select(agentColumns).from(agents).where(eq(agents.webhookToken, token)).get()
        return ok(row ? toAgent(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async searchThreads(owner, query, limit) {
      try {
        const words = titleWords(query).map(
          (w) => sql`lower(${agents.name}) like ${likePattern(w)} escape '\\'`,
        )
        const rows = db
          .select(agentColumns)
          .from(agents)
          .where(and(eq(agents.owner, owner), eq(agents.kind, 'thread'), ...words))
          .orderBy(desc(agents.createdAt), asc(agents.id))
          .limit(limit)
          .all()
        return ok(rows.map(toAgent))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async memory(agentId) {
      try {
        const row = db
          .select({ memory: agents.memory })
          .from(agents)
          .where(eq(agents.id, agentId))
          .get()
        return ok(row?.memory ?? '')
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setMemory(agentId, text) {
      try {
        db.update(agents).set({ memory: text }).where(eq(agents.id, agentId)).run()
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
          .update(agents)
          .set({ claimHolder: holder, claimUntil: until })
          .where(
            and(
              eq(agents.id, agentId),
              or(
                isNull(agents.claimHolder),
                eq(agents.claimHolder, holder),
                lte(agents.claimUntil, now),
              ),
            ),
          )
          .returning({ id: agents.id })
          .get()
        if (row !== undefined) return ok(undefined)
        const current = db
          .select({ holder: agents.claimHolder })
          .from(agents)
          .where(eq(agents.id, agentId))
          .get()
        if (current === undefined) return unavailable(`no agent ${agentId}`)
        return fail({ _tag: 'ClaimTaken', holder: current.holder ?? '' })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async release(agentId, holder) {
      try {
        db.update(agents)
          .set({ claimHolder: null, claimUntil: null })
          .where(and(eq(agents.id, agentId), eq(agents.claimHolder, holder)))
          .run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async requestStop(agentId) {
      try {
        db.update(agents).set({ stopRequested: true }).where(eq(agents.id, agentId)).run()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeStop(agentId) {
      try {
        const row = db
          .update(agents)
          .set({ stopRequested: false })
          .where(and(eq(agents.id, agentId), eq(agents.stopRequested, true)))
          .returning({ id: agents.id })
          .get()
        return ok(row !== undefined)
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
    async dueTimers(now, limit) {
      try {
        const rows = db
          .select()
          .from(agentTimers)
          .where(lte(agentTimers.nextAt, now))
          .orderBy(asc(agentTimers.nextAt), asc(agentTimers.agentId), asc(agentTimers.id))
          .limit(limit)
          .all()
        return ok(rows.map(toTimer))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextTimerAt() {
      try {
        const row = db
          .select({ nextAt: agentTimers.nextAt })
          .from(agentTimers)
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
