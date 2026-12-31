import {
  COMMAND_LINE_CLIENT,
  type WayInView,
  type Language,
  type LanguageChoice,
} from '@workers-intelligence-commons/wica-client/api'
import type { Hono } from 'hono'
import type { Role } from '../orgs/port.ts'
import type { Result } from '../result.ts'

export { newOpenToken, newScimToken } from './tokens.ts'

// The contract of the authentication module (ADR 0016, 0081). The rest of Wica sees only a
// `Principal`, from `Authenticator`; the authorization narrows what agents may do. The stores
// and `SignIn` are the ports the module's own adapters implement.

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
  /**
   * Beside every skill, those that other people wrote and its person gave it by name (ADR 0082).
   * Absent without any, and where the skills are a list, which names them too.
   */
  readonly shared?: readonly string[]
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
      /** Which session it is, by the hash of its token; only for `credential: 'session' | 'local'`. */
      readonly session?: string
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
      /**
       * The people other than its person whose words the turn follows (ADR 0082): it then reaches
       * itself, what it was given, and beyond that only what each of them may reach. Absent, its
       * person asked for the turn.
       */
      readonly askedBy?: readonly string[]
      /** Those of them who were only read before the turn began, so who did not ask for it. */
      readonly read?: readonly string[]
      /** A timer that repeats began the turn, so what is refused in it is refused at each time. */
      readonly repeats?: true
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

/**
 * What an access of a person is made from, such as the session that asks for an API key. An access
 * is made only while this still holds and the person has access, in one step with that check: once
 * something ended, nothing more comes from it, even from what was asked for before the end.
 */
export type Basis =
  | { readonly kind: 'session'; readonly tokenHash: string }
  | { readonly kind: 'passkey'; readonly id: string }
  /** The password whose hash this is, until it changes. */
  | { readonly kind: 'password'; readonly hash: string }
  /** A link that lets in, which this uses up. */
  | { readonly kind: 'link'; readonly hash: string; readonly now: Date }

/** What a person may choose for how Wica looks. */
export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]
/** The sizes of the text of the whole interface, from the smallest. */
export const TEXT_SIZES = ['usual', 'large', 'larger', 'largest'] as const
export type TextSize = (typeof TEXT_SIZES)[number]

/**
 * Who said that a person left: the SSO, which says the contrary by letting them in again, or a
 * directory through SCIM, which alone can bring them back.
 */
export type Leaver = 'sso' | 'scim'

export type Person = {
  readonly id: string
  readonly name: string
  /** Their address, in lowercase, once it is confirmed that it is theirs. */
  readonly email: string | null
  readonly createdAt: Date
  /** Set when the person left: nothing signs them in, and none of their agents works. */
  readonly deactivatedAt: Date | null
  /** Who said so; `null` while they have access. */
  readonly deactivatedBy: Leaver | null
  /** When the person finished or skipped the setup of their first visit; `null` until then. */
  readonly setupEndedAt: Date | null
  /** The theme the person chose, `system` for their system's; `null` while they never chose. */
  readonly theme: Theme | null
  /** The language the person chose, `system` for the one of the device they are on (ADR 0098). */
  readonly language: LanguageChoice
  /** The language of the device they used last; `null` until a page said it. */
  readonly systemLanguage: Language | null
  /** The size of the text the person chose; `null` while they never chose. */
  readonly textSize: TextSize | null
}

/** The provider of the identity of a person who may enter by Wica itself, whose subject is their id. */
export const OWN_PROVIDER = 'wica'

/**
 * The provider of the identity a guest has before an account, whose subject is their guest key (ADR
 * 0083). Someone with no other identity is a guest; an account adds one to the same person.
 */
export const GUEST_PROVIDER = 'guest'

/**
 * A way a person is known (ADR 0081): `wica` with their own id, or the address of an SSO with the
 * subject it gives them. The subject means nothing without the provider.
 */
export type Identity = { readonly provider: string; readonly subject: string }

/** The identity is someone else's, or the person has another one at this provider. */
export type IdentityTaken = { readonly _tag: 'IdentityTaken'; readonly personId: string }
/** Someone else confirmed this address. */
export type EmailTaken = { readonly _tag: 'EmailTaken' }

export type NewPerson = {
  readonly id: string
  readonly name: string
  /** The address, when it is confirmed. */
  readonly email?: string | null
  readonly at: Date
}

/** People, and the ways they are known: one at each provider. */
export interface PeopleStore {
  /** Creates a person with no identity, as the single-person instance does. */
  create(person: NewPerson): Promise<Result<Person, StorageFailure | EmailTaken>>
  /**
   * Creates a person known by `identity`. When the identity or the address already belongs to
   * someone, creates nothing.
   */
  createWithIdentity(
    person: NewPerson,
    identity: Identity,
  ): Promise<Result<Person, StorageFailure | IdentityTaken | EmailTaken>>
  get(personId: string): Promise<Result<Person | null, StorageFailure>>
  /** Everyone with an account, oldest first: guests are left out. */
  list(): Promise<Result<readonly Person[], StorageFailure>>
  rename(personId: string, name: string): Promise<Result<boolean, StorageFailure>>
  /**
   * Records that the person finished or skipped setup, at `at`; a second call keeps the first
   * date. False when the person does not exist.
   */
  endSetup(personId: string, at: Date): Promise<Result<boolean, StorageFailure>>
  /** Keeps what the person chose of how Wica looks and speaks, and leaves the rest; false when the person is unknown. */
  show(
    personId: string,
    display:
      | { readonly theme: Theme }
      | { readonly textSize: TextSize }
      | { readonly language?: LanguageChoice; readonly systemLanguage?: Language },
  ): Promise<Result<boolean, StorageFailure>>
  /**
   * Says that the person left, or with `null` that they are back; false when they do not exist, or
   * when they left after `unlessAfter`, so that an older word never brings them back.
   */
  setDeactivated(
    personId: string,
    left: { readonly at: Date; readonly by: Leaver } | null,
    unlessAfter?: Date,
  ): Promise<Result<boolean, StorageFailure>>
  /** Whether the person is a guest: known as one, and by no account. */
  isGuest(personId: string): Promise<Result<boolean, StorageFailure>>
  /**
   * Gives the guest an account: the name, the address and the way in become theirs, and everything
   * they made stays theirs. On a failure they are a guest as before.
   */
  adopt(
    account: NewPerson,
    identity: Identity,
  ): Promise<Result<void, StorageFailure | IdentityTaken | EmailTaken>>
  /** Takes back an account just given by `adopt`: the person is a guest again. */
  release(personId: string): Promise<Result<void, StorageFailure>>
  /** The person known by `identity`, or `null`. */
  owner(identity: Identity): Promise<Result<string | null, StorageFailure>>
  /** Adds `identity` to the person. Fails when it is taken, or when they have one there already. */
  link(
    personId: string,
    identity: Identity,
    at: Date,
  ): Promise<Result<void, StorageFailure | IdentityTaken>>
  /**
   * Adds `identity` to the person with a link that ties it, which this uses up with every other link
   * that ties one to them, in one step. False,
   * changing nothing, when the link no longer serves; it still does after `IdentityTaken`.
   */
  tie(
    personId: string,
    identity: Identity,
    link: { readonly hash: string; readonly now: Date },
  ): Promise<Result<boolean, StorageFailure | IdentityTaken>>
  /** The person's identities, oldest first. */
  identities(
    personId: string,
  ): Promise<Result<readonly (Identity & { linkedAt: Date })[], StorageFailure>>
  /** The people known at `provider` who have access, whom it is to be asked about by `now`. */
  toAsk(
    provider: string,
    now: Date,
    limit: number,
  ): Promise<Result<readonly (Identity & { readonly personId: string })[], StorageFailure>>
  /**
   * The people with an account and access, made before `before`, who are not known at `provider`,
   * oldest first; with `cut`, those an SSO took the access of too.
   */
  unknownTo(
    provider: string,
    before: Date,
    cut?: boolean,
  ): Promise<Result<readonly Person[], StorageFailure>>
  /** Says when the provider is to be asked about the identity again. */
  askAgain(identity: Identity, at: Date): Promise<Result<void, StorageFailure>>
  /**
   * Makes `email`, which is confirmed, the person's; it takes the place of an earlier one. False,
   * changing nothing, when `from` no longer holds.
   */
  setEmail(
    personId: string,
    email: string,
    from?: Basis | null,
  ): Promise<Result<boolean, StorageFailure | EmailTaken>>
  /** The person whose confirmed address is `email`, compared without case, or `null`. */
  byEmail(email: string): Promise<Result<string | null, StorageFailure>>
  /**
   * Erases the person, with their ways in, sessions, API keys, and the OAuth requests and
   * tokens they hold (ADR 0027). Erasing a person who does not exist changes nothing, so an
   * erasure that failed half way finishes when it runs again.
   */
  erase(personId: string): Promise<Result<void, StorageFailure>>
}

/** A person's password, as the hash that checks it. */
export type StoredPassword = {
  readonly personId: string
  /**
   * The address typed with it, in lowercase. It proves nothing unless it is the person's email, so
   * two people may have given the same one.
   */
  readonly address: string
  readonly hash: string
}

/**
 * What came of removing something that lets a person in: `last`, changing nothing, when they have
 * neither another passkey nor a password. `otherWay` says that something else lets them in too, such
 * as a link sent to their address.
 */
export type Removal = 'removed' | 'absent' | 'last'

export interface PasswordStore {
  /** Every password that goes with the address, compared without case. */
  ofAddress(address: string): Promise<Result<readonly StoredPassword[], StorageFailure>>
  of(personId: string): Promise<Result<StoredPassword | null, StorageFailure>>
  /**
   * Keeps the person's one password, in the place of the earlier one; false, keeping nothing, when
   * `from` no longer holds. With `alone`, every session of the person and what waits to let them in
   * end with the former password, in the same step.
   */
  set(
    password: StoredPassword,
    at: Date,
    how?:
      | { readonly from?: Basis | null; readonly alone?: false }
      | { readonly from: Extract<Basis, { kind: 'session' }>; readonly alone: true },
  ): Promise<Result<boolean, StorageFailure>>
  /** Changes the address typed with the person's password, if they have one. */
  readdress(personId: string, address: string): Promise<Result<void, StorageFailure>>
  /** Removes it, unless it is the last thing that lets the person in, even by removals at once. */
  remove(
    personId: string,
    left: { readonly otherWay: boolean },
  ): Promise<Result<Removal, StorageFailure>>
}

export type Passkey = {
  /** The identifier the browser gives it, in base64url. */
  readonly id: string
  readonly personId: string
  readonly name: string
  /** In base64. */
  readonly publicKey: string
  /** How many times it signed, for a device that counts. */
  readonly counter: number
  /** How a browser reaches it, such as `internal` or `usb`. */
  readonly transports: readonly string[]
  /**
   * Whether it has once checked who held it, by a finger, a face or a code: it must then each time.
   */
  readonly verified: boolean
  readonly createdAt: Date
  readonly usedAt: Date | null
}

export interface PasskeyStore {
  /** False, keeping nothing, when a passkey has this id already or `from` no longer holds. */
  add(passkey: Passkey, from?: Basis | null): Promise<Result<boolean, StorageFailure>>
  find(id: string): Promise<Result<Passkey | null, StorageFailure>>
  /** The person's passkeys, oldest first. */
  list(personId: string): Promise<Result<readonly Passkey[], StorageFailure>>
  /** Whether one of anyone's never checked who held it. */
  anyUnverified(): Promise<Result<boolean, StorageFailure>>
  /** Records that it signed, and whether it checked who held it, which it then always must. */
  used(
    id: string,
    signed: { readonly counter: number; readonly verified: boolean; readonly at: Date },
  ): Promise<Result<void, StorageFailure>>
  /** Removes it, unless it is the last thing that lets the person in, even by removals at once. */
  remove(
    personId: string,
    id: string,
    left: { readonly otherWay: boolean },
  ): Promise<Result<Removal, StorageFailure>>
}

/**
 * What serves once and soon ends: a link that lets someone in (`enter`), one that confirms an
 * address (`confirm`), and the challenge a passkey signs to be added or to let in.
 */
export type SignInProof = {
  readonly hash: string
  readonly kind: 'enter' | 'confirm' | 'tie' | 'add-passkey' | 'use-passkey'
  /** Whom it serves; `null` when that is not known yet. */
  readonly personId: string | null
  /** The address it was sent to; `null` when it was not sent. */
  readonly email: string | null
  readonly expiresAt: Date
}

export interface SignInProofStore {
  /** False, keeping nothing, when `from`, of the person `of`, no longer holds. */
  keep(
    proof: SignInProof,
    from?: { readonly of: string; readonly basis: Basis } | null,
  ): Promise<Result<boolean, StorageFailure>>
  /** The proof while it still serves, which leaves it as it is. */
  read(
    hash: string,
    kinds: readonly SignInProof['kind'][],
    now: Date,
  ): Promise<Result<SignInProof | null, StorageFailure>>
  /** Takes the proof, once: of two calls at the same time, one finds nothing. */
  take(
    hash: string,
    kinds: readonly SignInProof['kind'][],
    now: Date,
  ): Promise<Result<SignInProof | null, StorageFailure>>
  /** Whether one sent to `email` still serves at `now`. */
  serves(
    kind: SignInProof['kind'],
    email: string,
    now: Date,
  ): Promise<Result<boolean, StorageFailure>>
  /** Ends every proof that serves the person, or that went to their address. */
  forgetOf(personId: string): Promise<Result<void, StorageFailure>>
  /** Forgets those that ended at `now`. */
  forgetEnded(now: Date): Promise<Result<void, StorageFailure>>
}

/** How often something may be done: so many at once, then one more each time `everyMs` has passed. */
export type Rate = { readonly atOnce: number; readonly everyMs: number }

/** Counts what is tried, such as the passwords of an address, under names that say nothing of it. */
export interface SignInTryStore {
  /**
   * Takes one turn of `key`; the moment to come back at, taking nothing, when none is left. Each of
   * many turns asked at once is counted, and none of them is refused for the others' sake.
   */
  take(key: string, rate: Rate, now: Date): Promise<Result<Date | null, StorageFailure>>
  /** What `take` would answer, taking nothing. */
  next(key: string, rate: Rate, now: Date): Promise<Result<Date | null, StorageFailure>>
  /** Gives a turn back. */
  giveBack(key: string, rate: Rate): Promise<Result<void, StorageFailure>>
  /** Forgets what nothing is left of at `now`. */
  forgetBefore(now: Date): Promise<Result<void, StorageFailure>>
}

/** A person a directory takes care of through SCIM, under the names it gives them. */
export type ScimUser = {
  readonly personId: string
  readonly userName: string
  /** The identifier the directory has for them, which its SSO may give as their subject. */
  readonly externalId: string | null
}

/** What the administrators set about SCIM (ADR 0081). */
export type ScimSetting = {
  /** The hash of the bearer token the directory sends. */
  readonly tokenHash: string
  /**
   * The role each group gives, by the group's display name, in an organization created on first
   * use. A person in several groups of one organization takes the widest role.
   */
  readonly groups: Readonly<Record<string, GroupRole>>
  /**
   * The claim in which the SSO says the identifier the directory gives someone (`externalId`):
   * `SUBJECT_CLAIM` when absent.
   */
  readonly claim?: string
}

/** The identifier an SSO gives someone, which most directories give them too. */
export const SUBJECT_CLAIM = 'sub'

/** The role a group of the directory gives its members in an organization. */
export type GroupRole = { readonly organization: string; readonly role: Role }

export interface ScimUserStore {
  /** False, keeping nothing, when someone else has this `userName`. */
  put(user: ScimUser): Promise<Result<boolean, StorageFailure>>
  get(personId: string): Promise<Result<ScimUser | null, StorageFailure>>
  byExternalId(externalId: string): Promise<Result<ScimUser | null, StorageFailure>>
  /** All of them, or the one of `userName`, ordered by `userName`. */
  list(userName?: string): Promise<Result<readonly ScimUser[], StorageFailure>>
}

export type Session = {
  readonly personId: string
  readonly signedInAt: Date
  /** The passkey the person came in with; `null` when they came in another way. */
  readonly passkeyId: string | null
}

/** Browser sessions, stored by the hash of their token. */
export interface SessionStore {
  /** False, opening nothing, when the person has no access or `from` no longer holds. */
  open(
    session: {
      tokenHash: string
      personId: string
      signedInAt: Date
      expiresAt: Date
      passkeyId?: string | null
    },
    from?: Basis | null,
  ): Promise<Result<boolean, StorageFailure>>
  /** The session of `tokenHash` that has not expired at `now`, or `null`. */
  find(tokenHash: string, now: Date): Promise<Result<Session | null, StorageFailure>>
  /** The sessions of the person that have not expired at `now`, oldest first. */
  list(
    personId: string,
    now: Date,
  ): Promise<
    Result<readonly (Omit<Session, 'personId'> & { readonly tokenHash: string })[], StorageFailure>
  >
  /** Closes it, and says whose it was, if any. */
  close(tokenHash: string): Promise<Result<string | null, StorageFailure>>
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
  /** False, making none, when the person has no access or `from` no longer holds. */
  create(
    key: ApiKey & { personId: string; tokenHash: string },
    from?: Basis | null,
  ): Promise<Result<boolean, StorageFailure>>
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
  /** Keeps the key `id` of a person who has the identity of a guest. */
  create(guest: {
    id: string
    personId: string
    secretHash: string
    at: Date
  }): Promise<Result<void, StorageFailure>>
  /** The guest whose key `id` has the secret of `secretHash`; `null` once they have an account. */
  verify(id: string, secretHash: string): Promise<Result<string | null, StorageFailure>>
  /** Forgets the key of the person. */
  delete(personId: string): Promise<Result<void, StorageFailure>>
  /** Records that the guest sent a message at `at`. */
  markActive(personId: string, at: Date): Promise<Result<void, StorageFailure>>
  /**
   * The people still guests whose last message, or whose creation when they sent none, is at `before` or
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
  /** Takes one message of `day` off the count of `key`, when it has one. */
  giveBack(key: string, day: string): Promise<Result<void, StorageFailure>>
  /** Forgets the counts of the days before `day`. */
  forgetCountsBefore(day: string): Promise<Result<void, StorageFailure>>
}

/** How someone without an account comes in: by a link (ADR 0085), and no other way. */
export type Guests = {
  /** A new guest, with the cookie by which their browser proves them. */
  readonly make: (
    request: Request,
  ) => Promise<Result<{ readonly personId: string; readonly cookie: string }, StorageFailure>>
  /** Where on the network the request comes from; `null` when nothing tells it. */
  readonly placeOf: (request: Request) => string | null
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

/** The two tokens of a program, by their hashes. */
export type OAuthTokens = {
  readonly accessHash: string
  readonly accessExpiresAt: Date
  readonly refreshHash: string
  readonly refreshExpiresAt: Date
}

export type RefreshOutcome =
  | { readonly kind: 'rotated'; readonly grant: OAuthGrant }
  | { readonly kind: 'reused' }
  | { readonly kind: 'unknown' }

/**
 * The state of Wica's OAuth 2.1 server. What it holds of a person who lost their access gives nothing,
 * and stays as it is for when they are back.
 */
export interface OAuthStore {
  register(client: OAuthClient): Promise<Result<void, StorageFailure>>
  client(id: string): Promise<Result<OAuthClient | null, StorageFailure>>
  request(authorization: OAuthAuthorization): Promise<Result<void, StorageFailure>>
  /** The pending request `id` that has not expired at `now`, or `null`. */
  pending(id: string, now: Date): Promise<Result<OAuthAuthorization | null, StorageFailure>>
  /**
   * Approves the pending request for the person with the code of `codeHash`; false when it is gone,
   * the person has no access or `from` no longer holds.
   */
  approve(
    id: string,
    personId: string,
    codeHash: string,
    now: Date,
    from?: Basis | null,
  ): Promise<Result<boolean, StorageFailure>>
  /** Deletes a request, approved or not. */
  deny(id: string): Promise<Result<void, StorageFailure>>
  /** The approved request of `codeHash`, while its person has access. */
  approved(
    codeHash: string,
    now: Date,
  ): Promise<Result<(OAuthAuthorization & { personId: string }) | null, StorageFailure>>
  /**
   * Takes the approved request of `codeHash` and gives `tokens` of a new `family` for it, in one
   * step and once: `null`, giving nothing, when it is gone or its person has no access.
   */
  exchange(
    codeHash: string,
    family: string,
    tokens: OAuthTokens,
    now: Date,
  ): Promise<Result<OAuthGrant | null, StorageFailure>>
  /** Gives tokens that nothing was exchanged for, as to the command line of a local Wica. */
  issue(
    tokens: OAuthTokens & { family: string; grant: OAuthGrant },
  ): Promise<Result<void, StorageFailure>>
  /** The grant of the access token `hash` that has not expired at `now`, or `null`. */
  access(hash: string, now: Date): Promise<Result<OAuthGrant | null, StorageFailure>>
  /**
   * Uses the refresh token `hash` of the client once, and gives `tokens` in the place of those of
   * its family, in one step. A second use reports `reused` and revokes the whole family, since a
   * stolen token is then in two hands.
   */
  refresh(
    hash: string,
    clientId: string,
    tokens: OAuthTokens,
    now: Date,
  ): Promise<Result<RefreshOutcome, StorageFailure>>
  /** Revokes the family of the token `hash`, access or refresh, and says whose it was, if any. */
  revoke(hash: string): Promise<Result<string | null, StorageFailure>>
  /**
   * The programs the person signed in that still hold a token valid at `now`, by name, each with
   * every right those tokens give.
   */
  signedIn(personId: string, now: Date): Promise<Result<readonly SignedInProgram[], StorageFailure>>
  /**
   * Ends every token the person gave the client `clientId`, and every request of its they approved;
   * false when it held no token.
   */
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
  /** `null` once they are gone. */
  readonly invitedBy: string | null
  readonly invitedAt: Date
}

/** What a guest asked, or what an administrator answered them (ADR 0097). */
export type AccountRequest = {
  readonly personId: string
  /** In lowercase. */
  readonly email: string
  readonly askedAt: Date
  readonly answer: 'accepted' | 'refused' | null
  /** `null` while it waits. */
  readonly answeredAt: Date | null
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
  /**
   * Keeps the request of a guest for the address, in any case, in the place of the one they had: a
   * guest has one. False, changing nothing, when they were refused after `refusedSince`.
   */
  ask(
    request: { readonly personId: string; readonly email: string; readonly askedAt: Date },
    refusedSince: Date,
  ): Promise<Result<boolean, StorageFailure>>
  /** The request of the guest, answered or not; `null` when they have none. */
  requestOf(personId: string): Promise<Result<AccountRequest | null, StorageFailure>>
  /** The requests that wait, one for each address, whose first guest it names, oldest first. */
  requests(): Promise<Result<readonly AccountRequest[], StorageFailure>>
  /**
   * Answers everyone who waits with the address, in any case, and invites it in the same step when
   * they are accepted. False, changing nothing, when nobody waits with it.
   */
  answer(
    email: string,
    answer: 'accepted' | 'refused',
    by: { readonly personId: string; readonly at: Date },
  ): Promise<Result<boolean, StorageFailure>>
  /** Forgets the request of someone who has an account now. */
  forgetRequest(personId: string): Promise<Result<void, StorageFailure>>
}

/** The way people come in, as the storage last saw it (ADR 0081). */
export interface WayInStore {
  /**
   * Since when people come in by `way`, `wica` or the address of an SSO: from `now` when they came in
   * by another one until then.
   */
  since(way: string, now: Date): Promise<Result<Date, StorageFailure>>
}

/** Everything that has access to the account of a person, whatever it is. */
export interface AccessStore {
  /**
   * Ends all of it in one step: links and challenges, API keys, programs, sessions and passkeys. The
   * session `keep` stays, with the passkey it was opened with. When neither that passkey, nor a
   * password, nor `otherWay` would let the person in again, their passkeys stay.
   */
  endAll(
    personId: string,
    left: { readonly keep: string | null; readonly otherWay: boolean; readonly at: Date },
  ): Promise<Result<void, StorageFailure>>
}

/** Every store of the module, which a platform's composition root chooses together. */
export type AuthStores = {
  readonly access: AccessStore
  readonly people: PeopleStore
  readonly sessions: SessionStore
  readonly apiKeys: ApiKeyStore
  readonly earlierPrograms: EarlierProgramStore
  readonly guests: GuestStore
  readonly oauth: OAuthStore
  readonly signUp: SignUpStore
  readonly passwords: PasswordStore
  readonly passkeys: PasskeyStore
  readonly proofs: SignInProofStore
  readonly tries: SignInTryStore
  readonly scimUsers: ScimUserStore
  readonly wayIn: WayInStore
}

// ---------------------------------------------------------------------------------------------
// The way in

export type SignInFailure =
  | StorageFailure
  /** The person left, so nothing lets them in. */
  | { readonly _tag: 'PersonDeactivated' }
  /** What they came in with ended meanwhile, such as a password that someone just changed. */
  | { readonly _tag: 'ProofEnded' }
  /** They have no account, and the instance's sign-up rule lets them create none (ADR 0036). */
  | { readonly _tag: 'SignUpClosed' }

/** What the module gives the way in, to finish what it proved. */
export interface SignInContext {
  /**
   * Opens a session of the person in the browser of `request`, in the place of its earlier one,
   * unless they left or `from`, what they came in with, ended. Returns the `Set-Cookie` value to
   * send back.
   */
  enter(
    request: Request,
    personId: string,
    options?: {
      readonly lastsMs?: number
      readonly passkeyId?: string | null
      readonly from?: Basis | null
    },
  ): Promise<Result<string, SignInFailure>>
  /**
   * Makes the account of someone who proved a new way in, which `identity` names for their person
   * identifier. A guest of this browser gets it on the person they already are (ADR 0083). `undo`
   * takes it back, for a sign-in that cannot finish.
   */
  join(
    request: Request,
    account: Omit<NewPerson, 'id' | 'at'>,
    identity: (personId: string) => Identity,
  ): Promise<
    Result<
      { readonly personId: string; readonly undo: () => Promise<Result<void, StorageFailure>> },
      StorageFailure | IdentityTaken | EmailTaken
    >
  >
  /** Who the browser of `request` is signed in as, since when, and the hash that names the session. */
  session(
    request: Request,
  ): Promise<Result<(Session & { readonly tokenHash: string }) | null, StorageFailure>>
  /** Whether the sign-up rule lets someone who gives `address` create an account (ADR 0036). */
  admits(address: string): Promise<Result<boolean, StorageFailure>>
  /** An account was created for `address`: its invitation, if there was one, has served. */
  arrived(address: string): Promise<Result<void, StorageFailure>>
  /**
   * The place on the network `request` comes from, as the platform knows it: one address, or for
   * IPv6 the block one subscriber has. `null` when nothing the request cannot make up says it.
   */
  source(request: Request): string | null
  /** The page a sign-in leads to, and the one a refused sign-in comes back to, with `?error=<tag>`. */
  readonly pages: { readonly home: string; readonly signIn: string }
}

/** The way in as the sign-in page shows it. */
export type WayIn = WayInView extends infer View
  ? View extends { readonly mode: 'sign-in' }
    ? Omit<View, 'mode'>
    : never
  : never

/** The one way people enter this Wica, which whoever hosts it chose (ADR 0081). */
/** Those who had an account when people began to come in through the SSO and did not do it yet. */
export type Awaited = {
  readonly people: readonly Person[]
  /** Those of them who lost their access for it, and may have it back in the same way. */
  readonly cut: readonly Person[]
  /**
   * When they lose their access until they do; `null` while no administrator came in through the SSO,
   * since nothing shows yet that anyone can.
   */
  readonly until: Date | null
  /** False once the SSO let someone in without confirming their address, by which it finds people. */
  readonly byAddress: boolean
}

/** What this Wica saw of its SSO, by which it knows whether people can come in. */
export type SsoNote = {
  readonly issuer: string
  /** When an administrator was first seen to have come in through it, as an ISO 8601 date. */
  readonly cameIn: string | null
  /** Whether it says that it confirmed the addresses; `null` until it said something of one. */
  readonly confirms: boolean | null
  /** Why the last sign-in it began did not end, for an administrator; `null` when it did. */
  readonly problem: string | null
}

/** Where the note is kept, which every server of this Wica reads. */
export interface SsoNotes {
  read(): Promise<SsoNote | null>
  write(change: (now: SsoNote | null) => SsoNote | undefined): Promise<Result<void, StorageFailure>>
}

export interface SignIn {
  readonly way: WayIn['way']
  view(): WayIn
  /**
   * A link that lets the person in once, which someone passes on to them by hand, within a day
   * unless `lastsMs` says otherwise; absent where Wica lets nobody in itself. `null` when `from`,
   * the session of the person `of` who asks for it, no longer holds.
   */
  readonly linkFor?: (
    personId: string,
    options?: {
      readonly lastsMs?: number
      readonly from?: { readonly of: string; readonly basis: Basis }
    },
  ) => Promise<Result<{ readonly url: string; readonly until: Date } | null, StorageFailure>>
  /** Whether `linkFor` ties an account to the SSO, instead of letting its person in at once. */
  readonly ties?: true
  /** The SSO as the administrators see it, whose variables set it. */
  readonly sso?: { readonly url: string; readonly clientId: string; readonly returnAddress: string }
  /** Whether people can come in now, and what an administrator does when they cannot; `null` if so. */
  readonly trouble?: () => Promise<string | null>
  /** Who did not come in through the SSO yet; absent where Wica lets people in itself. */
  readonly awaited?: () => Promise<Result<Awaited, StorageFailure>>
  /**
   * Since when, within the last day, emails that let new people in did not leave because too many
   * were asked for; `null` when all of them did. Absent where Wica sends none.
   */
  readonly turnedAway?: () => Promise<Result<Date | null, StorageFailure>>
  /** Its routes, under `/auth/<way>`. */
  routes(context: SignInContext): Hono
  /**
   * What the way in does by itself, which the server calls on a timer: an SSO is asked again whether
   * people still have access, and what served its time is forgotten.
   */
  readonly tend: () => Promise<Result<void, StorageFailure>>
}

/** Checks passwords and makes their hashes, slowly on purpose. */
export interface PasswordHasher {
  /** A hash of `password`; `beside` are the ones already kept for the same address. */
  hash(password: string, beside?: readonly string[]): Promise<string>
  /**
   * Whether each of `hashes` is one of `password`. Without any, it takes as long as with one, so
   * that the time says nothing of who has an account.
   */
  verify(password: string, hashes: readonly string[]): Promise<readonly boolean[]>
  /** Whether `hash` was made with other settings than the ones used now. */
  outdated(hash: string): boolean
}

/** The browser session `principal` acts from, as what it makes is made from; `null` for a program. */
export const basisOf = (principal: Principal): Extract<Basis, { kind: 'session' }> | null =>
  principal.kind === 'person' && principal.session !== undefined
    ? { kind: 'session', tokenHash: principal.session }
    : null

/** The name under which what is open for the person hears that one of their accesses ended. */
export const accessTopic = (personId: string): string => `access:${personId}`
