import { doublePrecision, integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

export const quotaCaps = pgTable('quota_caps', {
  node: text('node').primaryKey(),
  kind: text('kind', { enum: ['amount', 'share'] }).notNull(),
  value: doublePrecision('value').notNull(),
})

export const quotaUsage = pgTable(
  'quota_usage',
  {
    node: text('node').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true, mode: 'date' }).notNull(),
    amount: doublePrecision('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.node, t.periodStart] })],
)

export const quotaWakeLimits = pgTable('quota_wake_limits', {
  node: text('node').primaryKey(),
  daily: integer('daily').notNull(),
})

export const quotaWakes = pgTable(
  'quota_wakes',
  {
    node: text('node').notNull(),
    day: timestamp('day', { withTimezone: true, mode: 'date' }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.node, t.day] })],
)
