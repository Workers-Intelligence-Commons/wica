import { index, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const machinePairings = pgTable(
  'machine_pairings',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull(),
    secretHash: text('secret_hash').notNull(),
    name: text('name').notNull(),
    suite: text('suite').notNull(),
    publicKey: text('public_key').notNull(),
    // JSON text in both dialects, so that the two schemas keep the same column types.
    description: text('description'),
    callback: text('callback'),
    createdAt: at('created_at').notNull(),
    expiresAt: at('expires_at').notNull(),
    machineId: text('machine_id'),
  },
  (t) => [uniqueIndex('machine_pairings_code').on(t.code)],
)

export const machines = pgTable(
  'machines',
  {
    id: text('id').primaryKey(),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    suite: text('suite').notNull(),
    publicKey: text('public_key').notNull(),
    description: text('description'),
    createdAt: at('created_at').notNull(),
    lastSeenAt: at('last_seen_at'),
    bootId: text('boot_id'),
    /** A visibility key of the orgs' port: `private`, `instance` or `organization:<id>`. */
    visibility: text('visibility').notNull().default('private'),
  },
  (t) => [index('machines_owner').on(t.owner), index('machines_visibility').on(t.visibility)],
)

export const machineLocalServers = pgTable(
  'machine_local_servers',
  {
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    command: text('command').notNull(),
    args: text('args').notNull(),
  },
  (t) => [primaryKey({ columns: [t.owner, t.name] })],
)

export const machineTasks = pgTable(
  'machine_tasks',
  {
    machineId: text('machine_id').notNull(),
    taskId: text('task_id').notNull(),
    conversationId: text('conversation_id').notNull(),
    bootId: text('boot_id').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.machineId, t.taskId] })],
)

/** The MCP servers people registered at an address, which the hub reaches over HTTP. */
export const machineEndpoints = pgTable(
  'machine_endpoints',
  {
    id: text('id').primaryKey(),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    createdAt: at('created_at').notNull(),
  },
  (t) => [index('machine_endpoints_owner').on(t.owner)],
)

export const machineBackgroundCalls = pgTable(
  'machine_background_calls',
  {
    conversationId: text('conversation_id').notNull(),
    callId: text('call_id').notNull(),
    owner: text('owner').notNull(),
    tool: text('tool').notNull(),
    input: text('input').notNull(),
    deadline: at('deadline').notNull(),
    createdAt: at('created_at').notNull(),
    sentAt: at('sent_at'),
    holder: text('holder'),
    heldUntil: at('held_until'),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.callId] })],
)
