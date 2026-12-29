import { accessColumns, accessKeys } from '../../../authz/adapters/postgres/schema.ts'
import {
  check,
  boolean,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  doublePrecision,
} from 'drizzle-orm/pg-core'
import { people } from '../../../auth/adapters/postgres/schema.ts'
import { organizations } from '../../../orgs/adapters/postgres/schema.ts'
import { machines } from '../../../machines/adapters/postgres/schema.ts'
import { distinct, oneAtMost } from '../../../storage.ts'

/**
 * A sign-in to a provider of models, the person's answer to its prompt, and how it ended, kept until
 * it expires.
 */
export const modelSignIns = pgTable('model_sign_ins', {
  id: text('id').primaryKey(),
  /** Who it belongs to: a person, an organization, or the instance when neither is named. */
  ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
  ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
    onDelete: 'cascade',
  }),
  provider: text('provider').notNull(),
  personId: text('person_id')
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' }),
  waiting: boolean('waiting').notNull(),
  answer: text('answer'),
  /** How it ended, once it did: the page the browser comes back to reads it. */
  ended: text('ended'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
})

/** The owners warned about a provider's subscription, once each. */
export const modelWarnings = pgTable(
  'model_warnings',
  {
    /** Who it belongs to: a person, an organization, or the instance when neither is named. */
    ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
    ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    provider: text('provider').notNull(),
    warnedAt: timestamp('warned_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [
    uniqueIndex('model_warnings_one').on(
      ...distinct(t.ownerPersonId, t.ownerOrganizationId),
      t.provider,
    ),
  ],
)

/** The identifier of this installation that providers ask of a sign-in: one row, under `key`. */
export const modelInstallation = pgTable('model_installation', {
  key: text('key').primaryKey(),
  id: text('id').notNull(),
})

/** The model servers an owner added (ADR 0049). */
export const modelServers = pgTable('model_servers', {
  id: text('id').primaryKey(),
  /** Who it belongs to: a person, an organization, or the instance when neither is named. */
  ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
  ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
    onDelete: 'cascade',
  }),
  name: text('name').notNull(),
  baseUrl: text('base_url').notNull(),
  api: text('api').notNull(),
  /** It is reached through a machine, and not at all once that machine is gone. */
  throughMachine: boolean('through_machine').notNull(),
  machineId: text('machine_id').references(() => machines.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
})

/** The model an owner uses by default, with its thinking level (ADR 0065): one row per owner. */
export const modelDefaults = pgTable(
  'model_defaults',
  {
    /** Who it belongs to: a person, an organization, or the instance when neither is named. */
    ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
    ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    model: text('model').notNull(),
    /** `null` leaves the level to the provider. */
    reasoning: text('reasoning'),
  },
  (t) => [
    uniqueIndex('model_defaults_one').on(...distinct(t.ownerPersonId, t.ownerOrganizationId)),
  ],
)

/** What a model costs an owner, where they said it themselves (ADR 0088): one row for each model. */
export const modelPrices = pgTable(
  'model_prices',
  {
    /** Who it belongs to: a person, an organization, or the instance when neither is named. */
    ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
    ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    /** As the agents name it, `<provider>/<model>`. */
    model: text('model').notNull(),
    /** In dollars for a million tokens of each kind. */
    input: doublePrecision('input').notNull(),
    output: doublePrecision('output').notNull(),
    cacheRead: doublePrecision('cache_read').notNull(),
    cacheWrite: doublePrecision('cache_write').notNull(),
  },
  (t) => [
    uniqueIndex('model_prices_one').on(
      ...distinct(t.ownerPersonId, t.ownerOrganizationId),
      t.model,
    ),
  ],
)

/**
 * The access to a provider of models, or to a model server, that an owner connected (ADR 0040), so
 * that what it is given to names a row (ADR 0082).
 */
export const modelConnections = pgTable(
  'model_connections',
  {
    id: text('id').primaryKey(),
    ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
    ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    /** A provider Wica knows, or the server below. */
    provider: text('provider').notNull(),
    serverId: text('server_id').references(() => modelServers.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('model_connections_one').on(
      ...distinct(t.ownerPersonId, t.ownerOrganizationId),
      t.provider,
    ),
    check('model_connections_one_owner', oneAtMost(t.ownerPersonId, t.ownerOrganizationId)),
  ],
)

/** Who each access to models is shared with (ADR 0082). */
export const modelAccess = pgTable(
  'model_access',
  {
    connectionId: text('connection_id')
      .notNull()
      .references(() => modelConnections.id, { onDelete: 'cascade' }),
    ...accessColumns(),
  },
  (t) => accessKeys('model_access', t.connectionId, t),
)
