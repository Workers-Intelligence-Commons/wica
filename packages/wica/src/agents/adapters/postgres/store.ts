import { and, asc, desc, eq, isNull, lte, or, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { ChangeInput, SyncLogOn } from '../../../sync/port.ts'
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

type Tx = PostgresDatabase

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

const agentRow = async (tx: Tx, id: string) => {
  const [row] = await tx.select(agentColumns).from(agents).where(eq(agents.id, id))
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
  // The update locks the agent's row, so wake-ups of one agent are numbered one after another.
  const [counter] = await tx
    .update(agents)
    .set({ queueSeq: sql`${agents.queueSeq} + 1` })
    .where(eq(agents.id, agentId))
    .returning({ seq: agents.queueSeq })
  if (counter === undefined) throw new Error(`no agent ${agentId}`)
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
 * The agents' storage on Postgres. A change to an agent and its change to the index stream commit
 * in one transaction. `changed` wakes the readers of the streams a transaction changed, once it
 * committed, so that they find the change.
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
    async createAgent(agent) {
      return withIndex(async (tx, index) => {
        await tx.insert(agents).values(newAgentRow(agent))
        const entry = indexChange(agent)
        if (entry) await index(entry.stream, entry.change)
        return agent
      })
    },
    async agent(id) {
      try {
        const row = await agentRow(db, id)
        return ok(row ? toAgent(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentsOf(owner, kind) {
      try {
        const rows = await db
          .select(agentColumns)
          .from(agents)
          .where(and(eq(agents.owner, owner), eq(agents.kind, kind)))
          .orderBy(asc(agents.createdAt), asc(agents.id))
        return ok(rows.map(toAgent))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async childrenOf(parentId) {
      try {
        const rows = await db
          .select(agentColumns)
          .from(agents)
          .where(eq(agents.parentId, parentId))
          .orderBy(asc(agents.createdAt), asc(agents.id))

        return ok(rows.map(toAgent))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async updateAgent(id, change) {
      const result = await withIndex(async (tx, index) => {
        const row = await agentRow(tx, id)
        if (row === undefined) return null
        const columns = changedColumns(change)
        if (Object.keys(columns).length > 0) {
          await tx.update(agents).set(columns).where(eq(agents.id, id))
        }
        const after = { ...toAgent(row), ...columns } as Agent
        const entry = indexChange(after)
        if (entry) await index(entry.stream, entry.change)
        return after
      })
      if (!result.ok) return result
      return result.value === null ? fail({ _tag: 'UnknownAgent', agentId: id }) : ok(result.value)
    },
    async claimPromotion(threadId, agentId) {
      try {
        const claimed = await db
          .update(agents)
          .set({ promotedTo: agentId })
          .where(and(eq(agents.id, threadId), isNull(agents.promotedTo)))
          .returning({ id: agents.id })
        return ok(claimed.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async giveThreads(from, to) {
      try {
        const given = await db
          .update(agents)
          .set({ owner: to })
          .where(and(eq(agents.owner, from), eq(agents.kind, 'thread')))
          .returning({ id: agents.id })
        return ok(given.length)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async agentByWebhook(token) {
      try {
        const [row] = await db
          .select(agentColumns)
          .from(agents)
          .where(eq(agents.webhookToken, token))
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
        const rows = await db
          .select(agentColumns)
          .from(agents)
          .where(and(eq(agents.owner, owner), eq(agents.kind, 'thread'), ...words))
          .orderBy(desc(agents.createdAt), asc(agents.id))
          .limit(limit)

        return ok(rows.map(toAgent))
      } catch (cause) {
        return unavailable(cause)
      }
    },

    async memory(agentId) {
      try {
        const [row] = await db
          .select({ memory: agents.memory })
          .from(agents)
          .where(eq(agents.id, agentId))
        return ok(row?.memory ?? '')
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setMemory(agentId, text) {
      try {
        await db.update(agents).set({ memory: text }).where(eq(agents.id, agentId))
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

        if (row !== undefined) return ok(undefined)
        const [current] = await db
          .select({ holder: agents.claimHolder })
          .from(agents)
          .where(eq(agents.id, agentId))

        if (current === undefined) return unavailable(`no agent ${agentId}`)
        return fail({ _tag: 'ClaimTaken', holder: current.holder ?? '' })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async release(agentId, holder) {
      try {
        await db
          .update(agents)
          .set({ claimHolder: null, claimUntil: null })
          .where(and(eq(agents.id, agentId), eq(agents.claimHolder, holder)))

        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async requestStop(agentId) {
      try {
        await db.update(agents).set({ stopRequested: true }).where(eq(agents.id, agentId))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeStop(agentId) {
      try {
        const [row] = await db
          .update(agents)
          .set({ stopRequested: false })
          .where(and(eq(agents.id, agentId), eq(agents.stopRequested, true)))
          .returning({ id: agents.id })

        return ok(row !== undefined)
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
    async dueTimers(now, limit) {
      try {
        const rows = await db
          .select()
          .from(agentTimers)
          .where(lte(agentTimers.nextAt, now))
          .orderBy(asc(agentTimers.nextAt), asc(agentTimers.agentId), asc(agentTimers.id))
          .limit(limit)

        return ok(rows.map(toTimer))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async nextTimerAt() {
      try {
        const [row] = await db
          .select({ nextAt: agentTimers.nextAt })
          .from(agentTimers)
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
