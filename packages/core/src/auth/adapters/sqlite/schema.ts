import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })

/** The people of Wica. */
export const people = sqliteTable('people', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Their address, in lowercase, once it is confirmed that it is theirs; one person has it. */
  email: text('email').unique(),
  createdAt: at('created_at').notNull(),
  deactivatedAt: at('deactivated_at'),
  /** Who said that they left: `sso`, asked again, or `scim`. */
  deactivatedBy: text('deactivated_by'),
  /** When the person finished or skipped the setup of their first visit. */
  setupEndedAt: at('setup_ended_at'),
  /** The theme the person chose, `system` for their system's; `null` while they never chose. */
  theme: text('theme'),
  /** The language the person chose, `system` for their device's; `null` while they never chose. */
  language: text('language'),
  /** The language of the device they used last. */
  systemLanguage: text('system_language'),
  /** The size of the text the person chose; `null` while they never chose. */
  textSize: text('text_size'),
})

/**
 * The ways each person is known (ADR 0081): `wica` with their own id, when they may enter by Wica
 * itself, or the address of an SSO with their subject there. One of each for a person.
 */
export const identities = sqliteTable(
  'identities',
  {
    provider: text('provider').notNull(),
    subject: text('subject').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    linkedAt: at('linked_at').notNull(),
    /** When the SSO is asked again whether the person has access. */
    askAgainAt: at('ask_again_at'),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.subject] }),
    uniqueIndex('identities_person').on(t.personId, t.provider),
  ],
)

/** The passkeys that prove a person to Wica itself. */
export const passkeys = sqliteTable(
  'passkeys',
  {
    /** The identifier the browser gives the credential, in base64url. */
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** In base64. */
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull(),
    /** How a browser reaches it, separated by commas. */
    transports: text('transports').notNull(),
    /** Whether it checked who held it, by a finger, a face or a code, the last time it had to. */
    verified: integer('verified', { mode: 'boolean' }).notNull(),
    createdAt: at('created_at').notNull(),
    usedAt: at('used_at'),
  },
  (t) => [index('passkeys_person').on(t.personId)],
)

/** The passwords that prove a person to Wica itself, one for a person. */
export const passwords = sqliteTable(
  'passwords',
  {
    personId: text('person_id')
      .primaryKey()
      .references(() => people.id, { onDelete: 'cascade' }),
    /**
     * The address typed with it, in lowercase. It proves nothing unless it is the person's email,
     * so two people may have given the same.
     */
    address: text('address').notNull(),
    hash: text('hash').notNull(),
    changedAt: at('changed_at').notNull(),
  },
  (t) => [index('passwords_address').on(t.address)],
)

/** What serves once and soon ends, by its hash: a link that lets in, the challenge of a passkey. */
export const signInProofs = sqliteTable('sign_in_proofs', {
  hash: text('hash').primaryKey(),
  kind: text('kind').notNull(),
  personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
  email: text('email'),
  expiresAt: at('expires_at').notNull(),
})

/**
 * What was tried, such as the passwords of an address, under a name that says nothing of it. `at` is
 * when nothing of it is left to count.
 */
export const signInTries = sqliteTable('sign_in_tries', {
  key: text('key').primaryKey(),
  at: at('at').notNull(),
})

/** The people a directory made or takes care of (SCIM), under the names it gives them. */
export const scimUsers = sqliteTable('scim_users', {
  personId: text('person_id')
    .primaryKey()
    .references(() => people.id, { onDelete: 'cascade' }),
  userName: text('user_name').notNull().unique(),
  externalId: text('external_id'),
})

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
    /** The passkey it was opened with, if it was. */
    passkeyId: text('passkey_id').references(() => passkeys.id, { onDelete: 'set null' }),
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
    /** The program: the API key or the OAuth client it comes in with. */
    apiKeyId: text('api_key_id').references(() => apiKeys.id, { onDelete: 'cascade' }),
    oauthClientId: text('oauth_client_id').references(() => oauthClients.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    /** Every right of its credentials, space-separated. */
    rights: text('rights').notNull(),
  },
  (t) => [unique('earlier_programs_program').on(t.personId, t.apiKeyId, t.oauthClientId)],
)

/**
 * The keys that prove the guests, who have the identity `guest` (ADR 0083): only the hash of their
 * secret is stored.
 */
export const guests = sqliteTable('guests', {
  id: text('id').primaryKey(),
  personId: text('person_id')
    .notNull()
    .unique()
    .references(() => people.id, { onDelete: 'cascade' }),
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
  invitedBy: text('invited_by').references(() => people.id, { onDelete: 'set null' }),
  invitedAt: at('invited_at').notNull(),
})

/** What each guest asked for, an account for an address in lowercase, and the answer (ADR 0097). */
export const accountRequests = sqliteTable(
  'account_requests',
  {
    personId: text('person_id')
      .primaryKey()
      .references(() => people.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    askedAt: at('asked_at').notNull(),
    answer: text('answer', { enum: ['accepted', 'refused'] }),
    answeredAt: at('answered_at'),
  },
  (t) => [index('account_requests_email').on(t.email)],
)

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
