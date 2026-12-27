import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })
const boolean = (name: string) => integer(name, { mode: 'boolean' })

/**
 * Conversations, with an agent or none (ADR 0023), channels and the seats of their agents (ADR
 * 0057). An agent and its direct conversation with its person share one row.
 */
export const conversations = sqliteTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    owner: text('owner').notNull(),
    organizationId: text('organization_id'),
    /** `agent`, `channel` or `seat` (ADR 0057); `null` for a conversation without agent. */
    agent: text('agent'),
    /** The agent that made this one (ADR 0057). */
    madeBy: text('parent_id'),
    /** Where a channel or a seat stands (ADR 0057), as JSON text; `null` for the others. */
    place: text('place'),
    title: text('title').notNull(),
    instructions: text('instructions').notNull(),
    model: text('model'),
    /** The thinking level that goes with `model` (ADR 0065); `null` leaves it to the provider. */
    reasoning: text('reasoning'),
    toolMode: text('tool_mode').notNull(),
    stopped: boolean('stopped').notNull(),
    webhookToken: text('webhook_token'),
    /** How many times the person rewrote the conversation (ADR 0033), which names its journal. */
    rewrites: integer('rewrites').notNull().default(0),
    /** The journal the person sees and the agent continues, by its number (ADR 0061). */
    branch: integer('branch').notNull().default(0),
    /** The branches of the thread (ADR 0061), as JSON text; `null` for none. */
    branches: text('branches'),
    /** The journals of the thread's earlier conversations (ADR 0057), as JSON text; `null` for none. */
    earlier: text('earlier'),
    /**
     * What the agent gets of each kind (ADR 0033, 0040), as JSON lists of identifiers; `null`
     * for every one its person may use.
     */
    connectors: text('connectors'),
    machines: text('machines'),
    skills: text('skills'),
    models: text('models'),
    /** What the person gave or took away until a moment, as JSON text (ADR 0056). */
    temporaryGrants: text('temporary_grants'),
    /** The agent's own rules on its tool calls (ADR 0040), as JSON text; `null` for none. */
    rules: text('rules'),
    /** The conversation's tools changed since its journal opened (ADR 0033). */
    toolsChanged: boolean('tools_changed').notNull().default(false),
    /** How the person arranges their list (ADR 0057): its folder, a favorite, hidden. */
    folder: text('folder'),
    favorite: boolean('favorite').notNull().default(false),
    hidden: boolean('hidden').notNull().default(false),
    createdAt: at('created_at').notNull(),

    memory: text('memory').notNull(),
    /** The last number given to a wake-up of the conversation's queue. */
    queueSeq: integer('queue_seq').notNull(),
    claimHolder: text('claim_holder'),
    claimUntil: at('claim_until'),
    stopRequested: boolean('stop_requested').notNull(),
    /** Who asked for the stop, as JSON text; `null` when the person did or none is asked. */
    stopBy: text('stop_by'),
    /** When the conversation went in the trash (ADR 0027); `null` outside it. */
    deletedAt: at('deleted_at'),
  },
  (t) => [
    index('conversations_owner_agent').on(t.owner, t.agent),
    index('conversations_parent').on(t.madeBy),
    index('conversations_deleted').on(t.deletedAt),
    uniqueIndex('conversations_webhook_token').on(t.webhookToken),
  ],
)

export const agentQueue = sqliteTable(
  'agent_queue',
  {
    agentId: text('agent_id').notNull(),
    seq: integer('seq').notNull(),
    key: text('key'),
    /** The wake-up, as JSON text. */
    wake: text('wake').notNull(),
    queuedAt: at('queued_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.agentId, t.seq] }),
    uniqueIndex('agent_queue_key').on(t.agentId, t.key),
  ],
)

export const agentTimers = sqliteTable(
  'agent_timers',
  {
    agentId: text('agent_id').notNull(),
    id: text('id').notNull(),
    setBy: text('set_by').notNull(),
    note: text('note').notNull(),
    nextAt: at('next_at').notNull(),
    everyMs: integer('every_ms'),
    /** When it would have fired, had this one time not been moved; its period counts from there. */
    movedFrom: at('moved_from'),
    /** When it was cancelled; it is kept a while so that it can be put back. */
    cancelledAt: at('cancelled_at'),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.id] }), index('agent_timers_next').on(t.nextAt)],
)

/** The checks of the agents (ADR 0076). */
export const agentChecks = sqliteTable(
  'agent_checks',
  {
    agentId: text('agent_id').notNull(),
    id: text('id').notNull(),
    note: text('note').notNull(),
    script: text('script').notNull(),
    everyMs: integer('every_ms').notNull(),
    nextAt: at('next_at'),
    trust: text('trust').notNull(),
    /** What a run kept for the next, as JSON text. */
    remembered: text('remembered'),
    failures: integer('failures').notNull(),
    /** Its last answer, as JSON text. */
    last: text('last'),
    /** Its run under way, as JSON text, whose calls are sealed. */
    run: text('run'),
    version: integer('version').notNull(),
    createdAt: at('created_at').notNull(),
    /** When it was stopped; it is kept a while so that it can be put back. */
    cancelledAt: at('cancelled_at'),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.id] }), index('agent_checks_next').on(t.nextAt)],
)

/** Each person's notification settings and permission rules, as JSON text. */
export const agentPersonSettings = sqliteTable('agent_person_settings', {
  personId: text('person_id').primaryKey(),
  notifications: text('notifications'),
  rules: text('rules'),
})

/** The notifications that wait to go, and those sent that may still show somewhere (ADR 0077). */
export const agentHeldNotifications = sqliteTable(
  'agent_held_notifications',
  {
    id: text('id').primaryKey(),
    personId: text('person_id').notNull(),
    agentId: text('agent_id').notNull(),
    title: text('title').notNull(),
    text: text('text').notNull(),
    urgency: text('urgency').notNull(),
    /** What it is about, who needs the person and where it is read, as JSON text. */
    about: text('about').notNull(),
    who: text('who').notNull(),
    path: text('path').notNull(),
    until: at('until').notNull(),
    /** When it was sent; `null` while it waits. */
    sentAt: at('sent_at'),
  },
  (t) => [
    index('agent_held_notifications_until').on(t.until),
    index('agent_held_notifications_person').on(t.personId),
  ],
)

export const agentEmbeddings = sqliteTable(
  'agent_embeddings',
  {
    conversationId: text('conversation_id').notNull(),
    itemId: text('item_id').notNull(),
    /** The vector, as JSON text. */
    vector: text('vector').notNull(),
    /** What made it: vectors of two models cannot be compared. */
    source: text('source').notNull().default(''),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.itemId] })],
)

/** The last item of each conversation's journal, which a conditional append compares. */
export const agentJournals = sqliteTable('agent_journals', {
  conversationId: text('conversation_id').primaryKey(),
  lastId: text('last_id').notNull(),
  count: integer('count').notNull(),
})
