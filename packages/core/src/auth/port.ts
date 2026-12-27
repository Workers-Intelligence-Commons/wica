import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import type { Hono } from 'hono'
import type { Result } from '../result.ts'

// The contract of the authentication module (ADR 0016). The rest of Wica sees only a
// `Principal`, from `Authenticator`; the authorization narrows what agents may do. The stores
// and `SignInMethod` are the ports the module's own adapters implement.

// ---------------------------------------------------------------------------------------------
// Principal and rights

/**
 * A right a principal holds. `wica` holds every right of its person; other rights are named by the
 * modules that check them.
 */
export type Right = string

/** The right that covers every other right of a person. */
export const ALL_RIGHTS: Right = 'wica'

/**
 * How a person's request proved who they are. A guest, a person created without an account yet
 * (ADR 0040), proves itself with its guest key.
 */
export type Credential = 'session' | 'api-key' | 'oauth' | 'local' | 'guest'

/** The kinds of resource a person gives each of their agents one by one (ADR 0040). */
export type GrantedKind = 'connector' | 'machine' | 'skill' | 'model'

/**
 * What an agent gets of each kind: the ids its person chose, or `null` for every one its person
 * may use.
 */
export type Grants = { readonly [K in GrantedKind]: readonly string[] | null } & {
  /** What the person gave or took away until a moment, over those lists (ADR 0056). */
  readonly temporary?: readonly TemporaryGrant[]
}

/** A resource given to an agent, or taken from it, until a moment. */
export type TemporaryGrant = {
  readonly kind: GrantedKind
  readonly id: string
  readonly given: boolean
  /** An ISO 8601 date. */
  readonly until: string
}

/** Who a request acts as. */
export type Principal =
  | {
      readonly kind: 'person'
      readonly personId: string
      readonly credential: Credential
      readonly rights: readonly Right[]
      /** The program that acts for the person, for `credential: 'api-key' | 'oauth'`. */
      readonly program?: string
      /** When the session signed in; only for `credential: 'session' | 'local'`. */
      readonly signedInAt?: Date
    }
  | {
      /**
       * An agent acting under its own identity, on behalf of its person, with the rights of an
       * agent and the resources its person gave it (ADR 0040).
       */
      readonly kind: 'agent'
      readonly agentId: string
      readonly personId: string
      /**
       * The conversation it acts in when it is not its direct one with its person, such as its
       * seat in a channel (ADR 0057).
       */
      readonly conversationId?: string
      readonly rights: readonly Right[]
      readonly grants: Grants
    }

/**
 * Whether the person acts themself, from Wica's interface (ADR 0056). An agent, an API key and a
 * program signed in with OAuth act for them, under the rules on tool calls, and answer nothing in
 * their place.
 */
export const isInterface = (principal: Principal): boolean =>
  principal.kind === 'person' &&
  principal.credential !== 'api-key' &&
  principal.credential !== 'oauth'

/**
 * Whether the person sits in front of an editor they connected through Wica's command line (ADR
 * 0017). They talk to their agents there and allow or refuse one call, and nothing more than
 * another program may do: no change of permission, and no secret.
 */
export const isEditor = (principal: Principal): boolean =>
  principal.kind === 'person' &&
  principal.credential === 'oauth' &&
  principal.program === `client:${COMMAND_LINE_CLIENT}`

/** What a program that gives no name of its own is called. */
export const UNNAMED_PROGRAM = 'Unnamed application'

/**
 * The name the person knows the OAuth client `id` by. Anyone may register a program under any name,
 * so one that says it is Wica counts as having none.
 */
export function clientName({ id, name }: { readonly id: string; readonly name: string }): string {
  const plain = name.normalize('NFKD').replaceAll(/\p{M}|\p{Cf}/gu, '')
  const asWica = /(?:^|[^\p{L}])wica(?:$|[^\p{L}])/iu.test(plain)
  return id !== COMMAND_LINE_CLIENT && asWica ? UNNAMED_PROGRAM : name
}

/** `rights` asks for nothing that `held` does not give. */
export function within(rights: readonly Right[], held: readonly Right[]): boolean {
  return held.includes(ALL_RIGHTS) || rights.every((right) => held.includes(right))
}

export type AuthenticationFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Tells who a request acts as. */
export interface Authenticator {
  /**
   * The principal of `request`, from its session cookie, its bearer token (API key or OAuth
   * access token) or its guest key; `null` when it carries none that is valid.
   */
  authenticate(request: Request): Promise<Result<Principal | null, AuthenticationFailure>>
}

// ---------------------------------------------------------------------------------------------
// Storage

export type StorageFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** What a person may choose for how Wica looks. */
export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]

export type Person = {
  readonly id: string
  readonly name: string
  readonly createdAt: Date
  /** Set when the directory removed the person: nothing signs them in any more. */
  readonly deactivatedAt: Date | null
  /** When the person finished or skipped the setup of their first visit; `null` until then. */
  readonly setupEndedAt: Date | null
  /** The theme the person chose, `system` for their system's; `null` while they never chose. */
  readonly theme: Theme | null
}

/** A way to sign in, at a provider: Wica's own accounts, an OIDC issuer, a SAML directory. */
export type Identity = { readonly provider: string; readonly subject: string }

export type IdentityTaken = { readonly _tag: 'IdentityTaken'; readonly personId: string }
export type LastIdentity = { readonly _tag: 'LastIdentity' }

/** People and the identities that sign them in. Never links two identities by their email. */
export interface PeopleStore {
  /** Creates a person with no identity, as the single-person instance does. */
  create(person: { id: string; name: string; at: Date }): Promise<Result<Person, StorageFailure>>
  /**
   * Creates a person signed in by `identity`. When the identity already belongs to someone, fails
   * with `IdentityTaken` and creates nothing.
   */
  createWithIdentity(
    person: { id: string; name: string; at: Date },
    identity: Identity,
  ): Promise<Result<Person, StorageFailure | IdentityTaken>>
  get(personId: string): Promise<Result<Person | null, StorageFailure>>
  /** Every person, oldest first. */
  list(): Promise<Result<readonly Person[], StorageFailure>>
  rename(personId: string, name: string): Promise<Result<boolean, StorageFailure>>
  /**
   * Records that the person finished or skipped setup, at `at`; a second call keeps the first
   * date. False when the person does not exist.
   */
  endSetup(personId: string, at: Date): Promise<Result<boolean, StorageFailure>>
  /** Keeps the theme the person chose; false when the person is unknown. */
  setTheme(personId: string, theme: Theme): Promise<Result<boolean, StorageFailure>>
  /** Sets or clears `deactivatedAt`; false when the person does not exist. */
  setDeactivated(personId: string, at: Date | null): Promise<Result<boolean, StorageFailure>>
  /** The person `identity` signs in, or `null`. */
  owner(identity: Identity): Promise<Result<string | null, StorageFailure>>
  /** Adds `identity` to the person. Fails with `IdentityTaken` when it belongs to anyone. */
  link(
    personId: string,
    identity: Identity,
    at: Date,
  ): Promise<Result<void, StorageFailure | IdentityTaken>>
  /** Removes `identity` from the person; refuses to remove their last one. False when absent. */
  unlink(
    personId: string,
    identity: Identity,
  ): Promise<Result<boolean, StorageFailure | LastIdentity>>
  /** The person's identities, oldest first. */
  identities(
    personId: string,
  ): Promise<Result<readonly (Identity & { linkedAt: Date })[], StorageFailure>>
  /**
   * Keeps the email address the provider vouched for at the identity's last sign-in, or forgets
   * it with `null`. Addresses compare without case. Nothing changes for an unknown identity.
   */
  setEmail(identity: Identity, email: string | null): Promise<Result<void, StorageFailure>>
  /**
   * The people one of whose identities has `email`, compared without case, ordered by id. Two
   * people may share an address, since Wica never joins identities by their email.
   */
  byEmail(email: string): Promise<Result<readonly string[], StorageFailure>>
  /** The identities of `provider`, with their person, ordered by subject. */
  byProvider(
    provider: string,
  ): Promise<Result<readonly (Identity & { personId: string })[], StorageFailure>>
  /**
   * Erases the person, with their identities, sessions, API keys, and the OAuth requests and
   * tokens they hold (ADR 0027). Erasing a person who does not exist changes nothing, so an
   * erasure that failed half way finishes when it runs again.
   */
  erase(personId: string): Promise<Result<void, StorageFailure>>
}

/** Browser sessions, stored by the hash of their token. */
export interface SessionStore {
  open(session: {
    tokenHash: string
    personId: string
    signedInAt: Date
    expiresAt: Date
  }): Promise<Result<void, StorageFailure>>
  /** The session of `tokenHash` that has not expired at `now`, or `null`. */
  find(
    tokenHash: string,
    now: Date,
  ): Promise<Result<{ personId: string; signedInAt: Date } | null, StorageFailure>>
  close(tokenHash: string): Promise<Result<void, StorageFailure>>
  /** Closes every session of the person. */
  closeAll(personId: string): Promise<Result<void, StorageFailure>>
}

export type ApiKey = {
  readonly id: string
  readonly name: string
  readonly rights: readonly Right[]
  readonly createdAt: Date
  /** When the key stops working by itself; `null` when it lasts until it is revoked. */
  readonly expiresAt: Date | null
}

/** A person's API keys for scripts, stored by the hash of their token. */
export interface ApiKeyStore {
  create(
    key: ApiKey & { personId: string; tokenHash: string },
  ): Promise<Result<void, StorageFailure>>
  /** The key of `tokenHash` that is neither revoked nor ended at `now`, or `null`. */
  find(
    tokenHash: string,
    now: Date,
  ): Promise<
    Result<{ id: string; personId: string; rights: readonly Right[] } | null, StorageFailure>
  >
  /** The person's keys that are not revoked, oldest first. */
  list(personId: string): Promise<Result<readonly ApiKey[], StorageFailure>>
  /** False when the person has no such key. */
  rename(personId: string, id: string, name: string): Promise<Result<boolean, StorageFailure>>
  /** False when the person has no such key, or it is already revoked. */
  revoke(personId: string, id: string, at: Date): Promise<Result<boolean, StorageFailure>>
}

/** A program the person connected, as their rules on tool calls name it. */
export type ConnectedProgram = {
  /** `key:<id>` for an API key, `client:<id>` for a program signed in with OAuth. */
  readonly program: string
  readonly name: string
  /** Every right its credentials give it. */
  readonly rights: readonly Right[]
}

/**
 * The programs connected before their calls followed the rules on tool calls (ADR 0056), which the
 * upgrade listed with the credentials. Each waits here until the person's rules, which may live in
 * another storage, hold one for it.
 */
export interface EarlierProgramStore {
  list(personId: string): Promise<Result<readonly ConnectedProgram[], StorageFailure>>
  /** Forgets every one of the person: their rules hold them now. */
  forget(personId: string): Promise<Result<void, StorageFailure>>
}

/** Guest keys and the counts of guests' daily messages. */
export interface GuestStore {
  create(guest: { id: string; secretHash: string; at: Date }): Promise<Result<void, StorageFailure>>
  /** The guest exists and its secret hashes to `secretHash`. */
  verify(id: string, secretHash: string): Promise<Result<boolean, StorageFailure>>
  delete(id: string): Promise<Result<void, StorageFailure>>
  /** Records that the guest sent a message at `at`. */
  markActive(id: string, at: Date): Promise<Result<void, StorageFailure>>
  /**
   * The guests whose last message, or whose creation when they sent none, is at `before` or
   * earlier, oldest first, at most `limit` (ADR 0029).
   */
  idle(before: Date, limit: number): Promise<Result<readonly string[], StorageFailure>>
  /**
   * Counts one message of `day` under every key in `keys`; false, counting nothing, when any key
   * has already reached `limit` that day.
   */
  count(
    keys: readonly string[],
    day: string,
    limit: number,
  ): Promise<Result<boolean, StorageFailure>>
  /** Forgets the counts of the days before `day`. */
  forgetCountsBefore(day: string): Promise<Result<void, StorageFailure>>
}

export type OAuthClient = {
  readonly id: string
  readonly name: string
  readonly redirectUris: readonly string[]
  /** Hash of the client secret; `null` for a public client, which proves itself with PKCE only. */
  readonly secretHash: string | null
  readonly createdAt: Date
}

/** An authorization request waiting for its person's decision, then its code. */
export type OAuthAuthorization = {
  readonly id: string
  readonly clientId: string
  readonly redirectUri: string
  readonly codeChallenge: string
  readonly rights: readonly Right[]
  readonly state: string | null
  readonly expiresAt: Date
}

export type OAuthGrant = {
  readonly clientId: string
  readonly personId: string
  readonly rights: readonly Right[]
}

export type RefreshOutcome =
  | { readonly kind: 'rotated'; readonly grant: OAuthGrant & { family: string } }
  | { readonly kind: 'reused' }
  | { readonly kind: 'unknown' }

/** The state of Wica's OAuth 2.1 server. */
export interface OAuthStore {
  register(client: OAuthClient): Promise<Result<void, StorageFailure>>
  client(id: string): Promise<Result<OAuthClient | null, StorageFailure>>
  request(authorization: OAuthAuthorization): Promise<Result<void, StorageFailure>>
  /** The pending request `id` that has not expired at `now`, or `null`. */
  pending(id: string, now: Date): Promise<Result<OAuthAuthorization | null, StorageFailure>>
  /** Approves the pending request for the person with the code of `codeHash`; false when gone. */
  approve(
    id: string,
    personId: string,
    codeHash: string,
    now: Date,
  ): Promise<Result<boolean, StorageFailure>>
  /** Deletes a request, approved or not. */
  deny(id: string): Promise<Result<void, StorageFailure>>
  /** Takes the approved request of `codeHash` once: a second call finds nothing. */
  redeem(
    codeHash: string,
    now: Date,
  ): Promise<Result<(OAuthAuthorization & { personId: string }) | null, StorageFailure>>
  issue(tokens: {
    family: string
    grant: OAuthGrant
    accessHash: string
    accessExpiresAt: Date
    refreshHash: string
    refreshExpiresAt: Date
  }): Promise<Result<void, StorageFailure>>
  /** The grant of the access token `hash` that has not expired at `now`, or `null`. */
  access(hash: string, now: Date): Promise<Result<OAuthGrant | null, StorageFailure>>
  /**
   * Uses the refresh token `hash` once. A second use reports `reused` and revokes its whole
   * family, since a stolen token is then in two hands.
   */
  refresh(hash: string, now: Date): Promise<Result<RefreshOutcome, StorageFailure>>
  /** Revokes the family of the token `hash`, access or refresh, if any. */
  revoke(hash: string): Promise<Result<void, StorageFailure>>
  /**
   * The programs the person signed in that still hold a token valid at `now`, by name, each with
   * every right those tokens give.
   */
  signedIn(personId: string, now: Date): Promise<Result<readonly SignedInProgram[], StorageFailure>>
  /** Ends every token the person gave the client `clientId`; false when it held none. */
  signOut(personId: string, clientId: string): Promise<Result<boolean, StorageFailure>>
}

/** A program the person signed in with OAuth, under the name its client registered. */
export type SignedInProgram = {
  readonly clientId: string
  readonly name: string
  readonly rights: readonly Right[]
}

/**
 * Who may create an account on the instance (ADR 0036): `open` lets anyone who reaches it,
 * `invitation` only an address an administrator invited.
 */
export const SIGN_UP_MODES = ['open', 'invitation'] as const
export type SignUpMode = (typeof SIGN_UP_MODES)[number]

/** The mode of an instance whose administrators never chose one. */
export const DEFAULT_SIGN_UP_MODE: SignUpMode = 'invitation'

/** An address an administrator invited to create an account. */
export type Invitation = {
  /** In lowercase. */
  readonly email: string
  /** The person who invited it. */
  readonly invitedBy: string
  readonly invitedAt: Date
}

/** The rule on creating accounts, which the instance's administrators set (ADR 0036). */
export interface SignUpStore {
  /** The mode the administrators chose; `DEFAULT_SIGN_UP_MODE` when they never chose. */
  mode(): Promise<Result<SignUpMode, StorageFailure>>
  setMode(mode: SignUpMode, at: Date): Promise<Result<void, StorageFailure>>
  /** Invites the address, in any case; inviting it again keeps the first invitation. */
  invite(invitation: Invitation): Promise<Result<void, StorageFailure>>
  /** Withdraws the invitation of the address, in any case; an absent one changes nothing. */
  withdraw(email: string): Promise<Result<void, StorageFailure>>
  /** Whether the address, in any case, is invited. */
  invited(email: string): Promise<Result<boolean, StorageFailure>>
  /** Every invitation, ordered by address. */
  invitations(): Promise<Result<readonly Invitation[], StorageFailure>>
}

/** Every store of the module, which a platform's composition root chooses together. */
export type AuthStores = {
  readonly people: PeopleStore
  readonly sessions: SessionStore
  readonly apiKeys: ApiKeyStore
  readonly earlierPrograms: EarlierProgramStore
  readonly guests: GuestStore
  readonly oauth: OAuthStore
  readonly signUp: SignUpStore
}

// ---------------------------------------------------------------------------------------------
// Ways to sign in

/**
 * What a sign-in method proved about the person in front of it. The identity's provider is the
 * method's `id`, so two methods never hand out the same identity.
 */
export type ProvedIdentity = {
  readonly subject: string
  /** The name to give a person created by this sign-in. */
  readonly name: string
  /**
   * The email address the provider vouches for, such as a confirmed one; absent when it vouches
   * for none. An organization's admins add a person by it.
   */
  readonly email?: string
  /**
   * The organizations the provider says the person belongs to, with their role in each (ADR
   * 0030); absent when the provider says nothing about them.
   */
  readonly organizations?: readonly ClaimedMembership[]
  /**
   * The address the person gave when the method created their account, confirmed or not, which
   * the sign-up rule checks against the invitations (ADR 0036); absent, `email` is checked.
   */
  readonly signUpAddress?: string
}

/** A membership a sign-in claims: the organization's name, as the provider gives it, and a role. */
export type ClaimedMembership = {
  readonly name: string
  readonly role: 'owner' | 'admin' | 'member' | 'viewer'
}

export type SignInFailure =
  | StorageFailure
  /** The identity belongs to another person than the one linking it. */
  | IdentityTaken
  /** The identity belongs to a person the directory removed. */
  | { readonly _tag: 'PersonDeactivated' }
  /** A link was asked without a session, or the session ended during the sign-in. */
  | { readonly _tag: 'LinkWithoutSession' }
  /** The identity has no account, and the instance's sign-up rule lets it create none (ADR 0036). */
  | { readonly _tag: 'SignUpClosed' }

/** What the module gives a sign-in method to finish a proof. */
export interface SignInContext {
  /**
   * Finishes a successful proof made in the browser of `request`: when the browser asked to link
   * a way to sign in, adds `identity` to its signed-in person; otherwise signs in the person of
   * `identity`, created on first use. Returns the `Set-Cookie` values to send back.
   */
  complete(
    request: Request,
    identity: ProvedIdentity,
  ): Promise<Result<{ personId: string; setCookies: readonly string[] }, SignInFailure>>
  /**
   * Whether the instance's sign-up rule lets someone who gives `address` create an account (ADR
   * 0036), for a method that creates its own account before `complete`, such as Wica's own
   * accounts.
   */
  admits(address: string): Promise<Result<boolean, StorageFailure>>
  /**
   * Whether someone signed in already with this method's identity `subject`, which is then a person
   * of Wica.
   */
  knows(subject: string): Promise<Result<boolean, StorageFailure>>
  /**
   * Ends every server session of the person this method's identity `subject` signs in, as after the
   * proof changed, such as a reset password. Nothing to do when no person has the identity.
   */
  endSessions(subject: string): Promise<Result<void, StorageFailure>>
  /** The page the browser returns to after a sign-in. */
  readonly returnTo: string
  /** The page the browser returns to after a failed sign-in, with `?error=<tag>`. */
  readonly failedTo: string
}

/** One way to sign in that the operator turns on. */
export interface SignInMethod {
  /**
   * The method's address under `/auth/methods/`, and the provider of the identities it proves.
   * Renaming it orphans those identities.
   */
  readonly id: string
  /** The name the sign-in page shows. */
  readonly label: string
  /**
   * How the sign-in page starts it: `redirect` sends the browser to `GET start`, `password` posts
   * a username and password to `POST start`, `accounts` uses Wica's own accounts' routes.
   */
  readonly flow: 'redirect' | 'password' | 'accounts'
  /**
   * Whether the method sends links by email (ADR 0021): sign-in links, address confirmations and
   * password resets. Only Wica's own accounts do, while the instance has an email sender.
   */
  readonly emailLinks?: boolean
  /**
   * The method signs people in from a company's directory, such as LDAP or SAML, which decides who
   * has an account: the instance's sign-up rule does not apply to it (ADR 0036).
   */
  readonly directory?: true
  /** The method's routes, mounted under `/auth/methods/<id>`. */
  routes(context: SignInContext): Hono
  /**
   * For a method that keeps passwords: sets a new password for its identity `subject` and ends
   * that identity's sessions with the method, as an administrator does when the instance sends no
   * email. `false` when the method has no such identity. Works once `routes` was called.
   */
  readonly setPassword?: (
    subject: string,
    password: string,
  ) => Promise<Result<boolean, StorageFailure | InvalidPassword>>
  /**
   * For a method that keeps an account for each identity, such as Wica's own accounts: erases the
   * account of identity `subject` and everything the method keeps of it, as when its person
   * deletes their account. Erasing an account that does not exist changes nothing. Works once
   * `routes` was called.
   */
  readonly forget?: (subject: string) => Promise<Result<void, StorageFailure>>
}

/** A password shorter or longer than the method takes. */
export type InvalidPassword = {
  readonly _tag: 'InvalidPassword'
  readonly min: number
  readonly max: number
}
