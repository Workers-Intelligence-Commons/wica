import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const quotaCaps = sqliteTable('quota_caps', {
  node: text('node').primaryKey(),
  kind: text('kind', { enum: ['amount', 'share'] }).notNull(),
  value: real('value').notNull(),
})

export const quotaUsage = sqliteTable(
  'quota_usage',
  {
    node: text('node').notNull(),
    periodStart: integer('period_start', { mode: 'timestamp_ms' }).notNull(),
    amount: real('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.node, t.periodStart] })],
)

export const quotaWakeLimits = sqliteTable('quota_wake_limits', {
  node: text('node').primaryKey(),
  daily: integer('daily').notNull(),
})

export const quotaWakes = sqliteTable(
  'quota_wakes',
  {
    node: text('node').notNull(),
    day: integer('day', { mode: 'timestamp_ms' }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.node, t.day] })],
)
