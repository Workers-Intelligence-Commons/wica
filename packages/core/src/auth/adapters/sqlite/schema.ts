import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })
const boolean = (name: string) => integer(name, { mode: 'boolean' })

/** The people of Wica. */
export const people = sqliteTable('people', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: at('created_at').notNull(),
  deactivatedAt: at('deactivated_at'),
  /** When the person finished or skipped the setup of their first visit. */
  setupEndedAt: at('setup_ended_at'),
  /** The theme the person chose, `system` for their system's; `null` while they never chose. */
  theme: text('theme'),
})

/** The ways each person signs in: one row per identity at a provider. */
export const identities = sqliteTable(
  'identities',
  {
    provider: text('provider').notNull(),
    subject: text('subject').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    linkedAt: at('linked_at').notNull(),
    /** The address the provider vouched for at the last sign-in, in lowercase, if any. */
    email: text('email'),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.subject] }),
    index('identities_person').on(t.personId),
    index('identities_email').on(t.email),
  ],
)

/** Browser sessions, by the hash of their cookie. */
export const sessions = sqliteTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    signedInAt: at('signed_in_at').notNull(),
    expiresAt: at('expires_at').notNull(),
  },
  (t) => [index('sessions_person').on(t.personId)],
)

/** API keys, by the hash of their token. `rights` is space-separated. */
export const apiKeys = sqliteTable(
  'api_keys',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    name: text('name').notNull(),
    rights: text('rights').notNull(),
    createdAt: at('created_at').notNull(),
    revokedAt: at('revoked_at'),
    /** When the key stops working by itself; `null` when it lasts. */
    expiresAt: at('expires_at'),
  },
  (t) => [index('api_keys_person').on(t.personId)],
)

/**
 * The programs connected before their calls followed the rules on tool calls (ADR 0056), until the
 * person's rules hold one for each. The upgrade writes them; nothing else adds one.
 */
export const earlierPrograms = sqliteTable(
  'earlier_programs',
  {
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    /** The program as the rules name it, such as `key:<id>`. */
    program: text('program').notNull(),
    name: text('name').notNull(),
    /** Every right of its credentials, space-separated. */
    rights: text('rights').notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.program] })],
)

/** Guest keys: only the hash of their secret is stored. */
export const guests = sqliteTable('guests', {
  id: text('id').primaryKey(),
  secretHash: text('secret_hash').notNull(),
  createdAt: at('created_at').notNull(),
  /** When the guest last sent a message; `null` before the first (ADR 0029). */
  activeAt: at('active_at'),
})

/** Guests' messages per UTC day, under each key that limits them. */
export const guestCounts = sqliteTable(
  'guest_counts',
  {
    key: text('key').notNull(),
    day: text('day').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.day] })],
)

/** Settings of the instance its administrators change, one row per setting, such as `sign_up`. */
export const instanceSettings = sqliteTable('instance_settings', {
  name: text('name').primaryKey(),
  value: text('value').notNull(),
  changedAt: at('changed_at').notNull(),
})

/** The addresses, in lowercase, an administrator invited to create an account (ADR 0036). */
export const signUpInvitations = sqliteTable('sign_up_invitations', {
  email: text('email').primaryKey(),
  invitedBy: text('invited_by').notNull(),
  invitedAt: at('invited_at').notNull(),
})

/** Clients of Wica's OAuth server, most registered by themselves. */
export const oauthClients = sqliteTable('oauth_clients', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  redirectUris: text('redirect_uris', { mode: 'json' }).$type<string[]>().notNull(),
  secretHash: text('secret_hash'),
  createdAt: at('created_at').notNull(),
})

/** Authorization requests: pending, then approved with a code until the code is redeemed. */
export const oauthAuthorizations = sqliteTable('oauth_authorizations', {
  id: text('id').primaryKey(),
  clientId: text('client_id')
    .notNull()
    .references(() => oauthClients.id, { onDelete: 'cascade' }),
  redirectUri: text('redirect_uri').notNull(),
  codeChallenge: text('code_challenge').notNull(),
  rights: text('rights').notNull(),
  state: text('state'),
  personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').unique(),
  expiresAt: at('expires_at').notNull(),
})

/** Access and refresh tokens, by hash. A family is every token born from one authorization. */
export const oauthTokens = sqliteTable(
  'oauth_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    family: text('family').notNull(),
    kind: text('kind').notNull(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClients.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    rights: text('rights').notNull(),
    expiresAt: at('expires_at').notNull(),
    usedAt: at('used_at'),
  },
  (t) => [index('oauth_tokens_family').on(t.family)],
)

// Wica's own accounts are kept by Better Auth: its users, sessions, credentials, verification
// codes and passkeys. A Better Auth user reaches a person through an identity. The property names
// are the ones Better Auth reads.

export const authUsers = sqliteTable('auth_users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull(),
  image: text('image'),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
})

export const authSessions = sqliteTable(
  'auth_sessions',
  {
    id: text('id').primaryKey(),
    expiresAt: at('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
  },
  (t) => [index('auth_sessions_user').on(t.userId)],
)

export const authAccounts = sqliteTable(
  'auth_accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: at('access_token_expires_at'),
    refreshTokenExpiresAt: at('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [index('auth_accounts_user').on(t.userId)],
)

export const authVerifications = sqliteTable(
  'auth_verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: at('expires_at').notNull(),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [index('auth_verifications_identifier').on(t.identifier)],
)

export const authPasskeys = sqliteTable(
  'auth_passkeys',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    credentialID: text('credential_id').notNull(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: boolean('backed_up').notNull(),
    transports: text('transports'),
    createdAt: at('created_at'),
    aaguid: text('aaguid'),
  },
  (t) => [
    index('auth_passkeys_user').on(t.userId),
    index('auth_passkeys_credential').on(t.credentialID),
  ],
)
