import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const connectors = sqliteTable(
  'connectors',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    /** The catalog entry it was made from; `null` for a server added by address. */
    catalogId: text('catalog_id'),
    /** The machine its requests go through (ADR 0047); `null` when Wica reaches it directly. */
    machineId: text('machine_id'),
    /** `person:<id>`, `organization:<id>` or `instance`. */
    ownerKey: text('owner_key').notNull(),
    /** `private`, `organization:<id>` or `instance`. */
    visibilityKey: text('visibility_key').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('connectors_owner_name').on(t.ownerKey, t.name),
    index('connectors_visibility').on(t.visibilityKey),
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
    createdBy: text('created_by').notNull(),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [uniqueIndex('connector_accounts_connector_label').on(t.connectorId, t.label)],
)

export const connectorSignIns = sqliteTable('connector_sign_ins', {
  state: text('state').primaryKey(),
  connectorId: text('connector_id').notNull(),
  accountId: text('account_id')
    .notNull()
    .references(() => connectorAccounts.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull(),
  verifier: text('verifier').notNull(),
  redirectUrl: text('redirect_url').notNull(),
  /** The Connector's address when the sign-in started. */
  serverUrl: text('server_url').notNull(),
  clientId: text('client_id').notNull(),
  discovery: text('discovery').notNull(),
  createdAt: at('created_at').notNull(),
  expiresAt: at('expires_at').notNull(),
})
