import { foreignKey, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { paidBy, rooms } from '../../../agents/adapters/sqlite/schema.ts'
import { people } from '../../../auth/adapters/sqlite/schema.ts'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })
const person = (name: string) =>
  text(name)
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' })

/**
 * The usernames (ADR 0085). The last one a person took is theirs now, and those they had before stay
 * theirs, so an address someone kept never leads to another person.
 */
export const usernames = sqliteTable(
  'usernames',
  {
    /** The name as `keyOf` folds it, so that two names that look alike are never two people's. */
    key: text('key').primaryKey(),
    username: text('username').notNull().unique(),
    personId: person('person_id'),
    takenAt: at('taken_at').notNull(),
  },
  (t) => [index('usernames_person').on(t.personId)],
)

/**
 * The usernames someone had that look like one they took since, whose place in `usernames` that one
 * has: they still lead to them.
 */
export const formerUsernames = sqliteTable('former_usernames', {
  username: text('username').primaryKey(),
  key: text('key')
    .notNull()
    .references(() => usernames.key, { onDelete: 'cascade' }),
})

/** Two people who accepted each other: one row from each side. */
export const contacts = sqliteTable(
  'contacts',
  { personId: person('person_id'), otherId: person('other_id'), since: at('since').notNull() },
  (t) => [primaryKey({ columns: [t.personId, t.otherId] }), index('contacts_other').on(t.otherId)],
)

/** The requests to become a contact that were not accepted. */
export const contactRequests = sqliteTable(
  'contact_requests',
  {
    fromId: person('from_id'),
    toId: person('to_id'),
    askedAt: at('asked_at').notNull(),
    /** When it was refused, which whoever asked is not told. */
    refusedAt: at('refused_at'),
    /** When whoever asked took back a request that was refused, which then still holds. */
    withdrawnAt: at('withdrawn_at'),
  },
  (t) => [primaryKey({ columns: [t.fromId, t.toId] }), index('contact_requests_to').on(t.toId)],
)

/** What is shared as soon as the request is accepted. */
export const contactRequestShares = sqliteTable(
  'contact_request_shares',
  {
    fromId: text('from_id').notNull(),
    toId: text('to_id').notNull(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    level: text('level', { enum: ['see', 'use', 'manage'] }).notNull(),
    /** What will pay for what they ask there (ADR 0089). */
    ...paidBy(),
  },
  (t) => [
    primaryKey({ columns: [t.fromId, t.toId, t.roomId] }),
    foreignKey({
      name: 'contact_request_shares_request',
      columns: [t.fromId, t.toId],
      foreignColumns: [contactRequests.fromId, contactRequests.toId],
    }).onDelete('cascade'),
    index('contact_request_shares_room').on(t.roomId),
  ],
)

/** Who blocked whom. */
export const blocks = sqliteTable(
  'blocks',
  { personId: person('person_id'), blockedId: person('blocked_id'), since: at('since').notNull() },
  (t) => [
    primaryKey({ columns: [t.personId, t.blockedId] }),
    index('blocks_blocked').on(t.blockedId),
  ],
)

/** When each person last had Wica open in front of them. */
export const peopleHere = sqliteTable('people_here', {
  personId: person('person_id').primaryKey(),
  at: at('at').notNull(),
})
