import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { people } from '../../../auth/adapters/sqlite/schema.ts'
import { organizations } from '../../../orgs/adapters/sqlite/schema.ts'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'
import { distinct } from '../../../storage.ts'

/**
 * Each table names a node by the organization, the person and the agent of its path, each when it
 * has one, and by none for the instance.
 */
export const quotaCaps = sqliteTable(
  'quota_caps',
  {
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').references(() => rooms.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['amount', 'share'] }).notNull(),
    value: real('value').notNull(),
  },
  (t) => [uniqueIndex('quota_caps_node').on(...distinct(t.organizationId, t.personId, t.agentId))],
)

/** The totals of before each call had a row (ADR 0088): nothing is added to them. */
export const quotaUsage = sqliteTable(
  'quota_usage',
  {
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').references(() => rooms.id, { onDelete: 'cascade' }),
    periodStart: integer('period_start', { mode: 'timestamp_ms' }).notNull(),
    amount: real('amount').notNull(),
  },
  (t) => [
    uniqueIndex('quota_usage_node').on(
      ...distinct(t.organizationId, t.personId, t.agentId),
      t.periodStart,
    ),
    index('quota_usage_person').on(t.personId),
    index('quota_usage_agent').on(t.agentId),
  ],
)

export const quotaWakeLimits = sqliteTable(
  'quota_wake_limits',
  {
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').references(() => rooms.id, { onDelete: 'cascade' }),
    daily: integer('daily').notNull(),
  },
  (t) => [
    uniqueIndex('quota_wake_limits_node').on(...distinct(t.organizationId, t.personId, t.agentId)),
  ],
)

export const quotaWakes = sqliteTable(
  'quota_wakes',
  {
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').references(() => rooms.id, { onDelete: 'cascade' }),
    day: integer('day', { mode: 'timestamp_ms' }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    uniqueIndex('quota_wakes_node').on(...distinct(t.organizationId, t.personId, t.agentId), t.day),
  ],
)
