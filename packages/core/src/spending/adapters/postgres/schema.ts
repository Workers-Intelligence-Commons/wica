import { bigint, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { banks, rooms } from '../../../agents/adapters/postgres/schema.ts'
import { people } from '../../../auth/adapters/postgres/schema.ts'
import { organizations } from '../../../orgs/adapters/postgres/schema.ts'

/**
 * One row for each call that is paid for (ADR 0088), written before the call at the most it can cost.
 * A row belongs to whose key pays, and goes with them; who and what it was for may be erased before.
 */
export const spendings = pgTable(
  'spendings',
  {
    id: text('id').primaryKey(),
    at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull(),
    /** Whose key pays: a person, an organization, or the instance when neither is named. */
    payerPersonId: text('payer_person_id').references(() => people.id, { onDelete: 'cascade' }),
    payerOrganizationId: text('payer_organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    /** The person it counts for, in what each one spent of a key. */
    personId: text('person_id').references(() => people.id, { onDelete: 'set null' }),
    /** Who asked for the work. */
    askedBy: text('asked_by').references(() => people.id, { onDelete: 'set null' }),
    /** The Wicamarade or the conversation the call was for. */
    roomId: text('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    /** The Wicamarade whose budget it takes from: the one that made it, up to the first. */
    budgetId: text('budget_id').references(() => rooms.id, { onDelete: 'set null' }),
    /** What the call was for, which stays once the room is gone. */
    usedFor: text('used_for').notNull(),
    /** The bank it was spent through (ADR 0089). */
    bankId: text('bank_id').references(() => banks.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    /** `amount`, `subscription` or `unknown`: only the first says an amount. */
    kind: text('kind', { enum: ['amount', 'subscription', 'unknown'] }).notNull(),
    /** In billionths of a dollar. */
    amount: bigint('amount', { mode: 'number' }).notNull(),
    input: integer('input').notNull(),
    output: integer('output').notNull(),
    cacheRead: integer('cache_read').notNull(),
    cacheWrite: integer('cache_write').notNull(),
    /** What the voice is counted in (ADR 0094). */
    seconds: integer('seconds').notNull().default(0),
    characters: integer('characters').notNull().default(0),
    /** `held` during the call, then `settled`, or `estimate` when nothing said what it cost. */
    state: text('state', { enum: ['held', 'settled', 'estimate'] }).notNull(),
  },
  (t) => [
    index('spendings_payer_person').on(t.payerPersonId, t.at),
    index('spendings_payer_organization').on(t.payerOrganizationId, t.at),
    index('spendings_at').on(t.at),
    index('spendings_person').on(t.personId),
    index('spendings_asked_by').on(t.askedBy),
    index('spendings_room').on(t.roomId),
    index('spendings_budget').on(t.budgetId),
    index('spendings_bank').on(t.bankId, t.personId),
  ],
)
