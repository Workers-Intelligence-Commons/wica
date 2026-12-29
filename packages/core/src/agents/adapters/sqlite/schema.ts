import { accessColumns, accessKeys } from '../../../authz/adapters/sqlite/schema.ts'
import {
  type AnySQLiteColumn,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { people } from '../../../auth/adapters/sqlite/schema.ts'
import { organizations } from '../../../orgs/adapters/sqlite/schema.ts'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })
const boolean = (name: string) => integer(name, { mode: 'boolean' })

/**
 * Every room there is, which is every conversation, channel and seat, with the person it belongs to
 * (ADR 0082). What names a room names this row, wherever the room itself is kept.
 */
export const rooms = sqliteTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    /**
     * `null` only on Cloudflare after the upgrade that made this table, until the object that holds
     * the person's rooms says whose the room is.
     */
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
  },
  (t) => [unique('rooms_id_person').on(t.id, t.personId)],
)

/**
 * Conversations, with an agent or none (ADR 0023), channels and the seats of their agents (ADR
 * 0057). An agent and its direct conversation with its person share one row.
 */
export const conversations = sqliteTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    owner: text('owner').notNull(),
    organizationId: text('organization_id').references(() => organizations.id),
    /** `agent`, `channel` or `seat` (ADR 0057); `null` for a conversation without agent. */
    agent: text('agent'),
    /** The agent that made this one (ADR 0057). */
    madeBy: text('parent_id').references((): AnySQLiteColumn => conversations.id, {
      onDelete: 'set null',
    }),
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
    // The directory of the rooms says whose each one is, and a room there and its row here agree.
    foreignKey({
      name: 'conversations_room',
      columns: [t.id, t.owner],
      foreignColumns: [rooms.id, rooms.personId],
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('conversations_owner_agent').on(t.owner, t.agent),
    index('conversations_parent').on(t.madeBy),
    index('conversations_deleted').on(t.deletedAt),
    uniqueIndex('conversations_webhook_token').on(t.webhookToken),
  ],
)

export const agentQueue = sqliteTable(
  'agent_queue',
  {
    agentId: text('agent_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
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
    agentId: text('agent_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    setBy: text('set_by').notNull(),
    /** Who asked for it, when it was not the agent's owner (ADR 0082). */
    askedBy: text('asked_by').references(() => people.id, { onDelete: 'cascade' }),
    note: text('note').notNull(),
    nextAt: at('next_at').notNull(),
    everyMs: integer('every_ms'),
    /** When it would have fired, had this one time not been moved; its period counts from there. */
    movedFrom: at('moved_from'),
    /** When it was cancelled; it is kept a while so that it can be put back. */
    cancelledAt: at('cancelled_at'),
  },
  (t) => [
    primaryKey({ columns: [t.agentId, t.id] }),
    index('agent_timers_next').on(t.nextAt),
    index('agent_timers_asked').on(t.askedBy),
  ],
)

/** The checks of the agents (ADR 0076). */
export const agentChecks = sqliteTable(
  'agent_checks',
  {
    agentId: text('agent_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    note: text('note').notNull(),
    script: text('script').notNull(),
    everyMs: integer('every_ms').notNull(),
    nextAt: at('next_at'),
    trust: text('trust').notNull(),
    /** Who asked for it, when it was not the agent's owner (ADR 0082). */
    askedBy: text('asked_by').references(() => people.id, { onDelete: 'cascade' }),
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
  (t) => [
    primaryKey({ columns: [t.agentId, t.id] }),
    index('agent_checks_next').on(t.nextAt),
    index('agent_checks_asked').on(t.askedBy),
  ],
)

/** Each person's notification settings and permission rules, as JSON text. */
export const agentPersonSettings = sqliteTable('agent_person_settings', {
  personId: text('person_id')
    .primaryKey()
    .references(() => people.id, { onDelete: 'cascade' }),
  notifications: text('notifications'),
  rules: text('rules'),
})

/** The notifications that wait to go, and those sent that may still show somewhere (ADR 0077). */
export const agentHeldNotifications = sqliteTable(
  'agent_held_notifications',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    agentId: text('agent_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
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
    /** The journal, and the room it is of. */
    conversationId: text('conversation_id').notNull(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    /** The vector, as JSON text. */
    vector: text('vector').notNull(),
    /** What made it: vectors of two models cannot be compared. */
    source: text('source').notNull().default(''),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.itemId] }),
    index('agent_embeddings_room').on(t.roomId),
  ],
)

/** The last item of each conversation's journal, which a conditional append compares. */
export const agentJournals = sqliteTable(
  'agent_journals',
  {
    /** The journal, and the room it is of. */
    conversationId: text('conversation_id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    lastId: text('last_id').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [index('agent_journals_room').on(t.roomId)],
)

/**
 * The links that open a room to whoever has one (ADR 0085). Every access someone got by a link names
 * it, so a link that is closed takes them all with it.
 */
export const links = sqliteTable(
  'links',
  {
    id: text('id').primaryKey(),
    /** What the address holds, which whoever may share the room reads again to send it. */
    token: text('token').notNull().unique(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    /** What the room is: `agent` or `channel`. */
    kind: text('kind', { enum: ['agent', 'channel'] }).notNull(),
    /** `see` or `use`: a link lets nobody settle anything. */
    level: text('level', { enum: ['see', 'use'] }).notNull(),
    madeBy: text('made_by')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    /** Whether it was made from an access of `madeBy`, with which it ends, not for the owner. */
    fromAccess: boolean('from_access').notNull().default(false),
    createdAt: at('created_at').notNull(),
  },
  (t) => [index('links_room').on(t.roomId), index('links_made_by').on(t.madeBy)],
)

/** Those a link no longer opens for, since someone took them out of its room (ADR 0087). */
export const linkRemovals = sqliteTable(
  'link_removals',
  {
    linkId: text('link_id')
      .notNull()
      .references(() => links.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.linkId, t.personId] }),
    index('link_removals_person').on(t.personId),
  ],
)

/** The link an access came by; none when it was given to someone by name. */
const linkId = () => text('link_id').references(() => links.id, { onDelete: 'cascade' })

/** Who each Wicamarade is shared with, whole (ADR 0082). */
export const agentAccess = sqliteTable(
  'agent_access',
  {
    agentId: text('agent_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    ...accessColumns(),
    linkId: linkId(),
  },
  (t) => accessKeys('agent_access', t.agentId, t, t.linkId),
)

/** Who each channel is shared with (ADR 0082). */
export const channelAccess = sqliteTable(
  'channel_access',
  {
    channelId: text('channel_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    ...accessColumns(),
    linkId: linkId(),
  },
  (t) => accessKeys('channel_access', t.channelId, t, t.linkId),
)

/**
 * The Wicamarades of each channel, in the order they joined (ADR 0057). The people who read and write
 * there beside its owner are those it is shared with.
 */
export const channelMembers = sqliteTable(
  'channel_members',
  {
    channelId: text('channel_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    agentId: text('agent_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.channelId, t.agentId] }),
    index('channel_members_agent').on(t.agentId),
  ],
)
