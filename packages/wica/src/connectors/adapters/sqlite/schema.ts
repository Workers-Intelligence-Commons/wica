import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const connectors = sqliteTable(
  'connectors',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    /** `person:<id>`, `organization:<id>` or `instance`. */
    ownerKey: text('owner_key').notNull(),
    /** `private`, `organization:<id>` or `instance`. */
    visibilityKey: text('visibility_key').notNull(),
    auth: text('auth', { enum: ['none', 'key', 'oauth'] }).notNull(),
    status: text('status', { enum: ['ready', 'sign-in'] }).notNull(),
    clientTokenUrl: text('client_token_url'),
    clientId: text('client_id'),
    createdBy: text('created_by').notNull(),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('connectors_owner_name').on(t.ownerKey, t.name),
    index('connectors_visibility').on(t.visibilityKey),
  ],
)

export const connectorSignIns = sqliteTable('connector_sign_ins', {
  state: text('state').primaryKey(),
  connectorId: text('connector_id')
    .notNull()
    .references(() => connectors.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull(),
  verifier: text('verifier').notNull(),
  redirectUrl: text('redirect_url').notNull(),
  /** The Connector's address when the sign-in started; empty for one started before it was kept. */
  serverUrl: text('server_url').notNull().default(''),
  clientId: text('client_id').notNull(),
  discovery: text('discovery').notNull(),
  createdAt: at('created_at').notNull(),
  expiresAt: at('expires_at').notNull(),
})
