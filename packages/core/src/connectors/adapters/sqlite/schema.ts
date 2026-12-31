import { accessColumns, accessKeys } from '../../../authz/adapters/sqlite/schema.ts'
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { people } from '../../../auth/adapters/sqlite/schema.ts'
import { organizations } from '../../../orgs/adapters/sqlite/schema.ts'
import { machines } from '../../../machines/adapters/sqlite/schema.ts'
import { distinct, oneAtMost } from '../../../storage.ts'

const boolean = (name: string) => integer(name, { mode: 'boolean' })

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const connectors = sqliteTable(
  'connectors',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    /** The catalog entry it was made from; `null` for a server added by address. */
    catalogId: text('catalog_id'),
    /** Its requests go through a machine (ADR 0047), and nowhere once that machine is gone. */
    throughMachine: boolean('through_machine').notNull(),
    machineId: text('machine_id').references(() => machines.id, { onDelete: 'set null' }),
    /** Who it belongs to: a person, an organization, or the instance when neither is named. */
    ownerPersonId: text('owner_person_id').references(() => people.id, { onDelete: 'cascade' }),
    ownerOrganizationId: text('owner_organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    /** `private`, `organization:<id>` or `instance`. */
    createdBy: text('created_by').references(() => people.id, { onDelete: 'set null' }),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('connectors_owner_name').on(
      ...distinct(t.ownerPersonId, t.ownerOrganizationId),
      t.name,
    ),
    index('connectors_owner_person').on(t.ownerPersonId),
    index('connectors_owner_organization').on(t.ownerOrganizationId),
    check('connectors_one_owner', oneAtMost(t.ownerPersonId, t.ownerOrganizationId)),
  ],
)

export const connectorAccounts = sqliteTable(
  'connector_accounts',
  {
    id: text('id').primaryKey(),
    connectorId: text('connector_id')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    auth: text('auth', { enum: ['none', 'key', 'oauth'] }).notNull(),
    status: text('status', { enum: ['ready', 'sign-in'] }).notNull(),
    clientTokenUrl: text('client_token_url'),
    clientId: text('client_id'),
    createdBy: text('created_by').references(() => people.id, { onDelete: 'set null' }),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [uniqueIndex('connector_accounts_connector_label').on(t.connectorId, t.label)],
)

export const connectorSignIns = sqliteTable('connector_sign_ins', {
  state: text('state').primaryKey(),
  connectorId: text('connector_id')
    .notNull()
    .references(() => connectors.id, { onDelete: 'cascade' }),
  accountId: text('account_id')
    .notNull()
    .references(() => connectorAccounts.id, { onDelete: 'cascade' }),
  personId: text('person_id')
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' }),
  verifier: text('verifier').notNull(),
  redirectUrl: text('redirect_url').notNull(),
  /** The Connector's address when the sign-in started. */
  serverUrl: text('server_url').notNull(),
  clientId: text('client_id').notNull(),
  discovery: text('discovery').notNull(),
  createdAt: at('created_at').notNull(),
  expiresAt: at('expires_at').notNull(),
})

/** Who each Connector is shared with (ADR 0082). */
export const connectorAccess = sqliteTable(
  'connector_access',
  {
    connectorId: text('connector_id')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    ...accessColumns(),
  },
  (t) => accessKeys('connector_access', t.connectorId, t),
)
