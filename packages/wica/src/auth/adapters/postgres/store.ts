import { and, asc, eq, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import { DEFAULT_SIGN_UP_MODE, SIGN_UP_MODES, type SignUpMode, THEMES } from '../../port.ts'
import type {
  ApiKeyStore,
  EarlierProgramStore,
  AuthStores,
  GuestStore,
  Identity,
  OAuthStore,
  PeopleStore,
  Person,
  RefreshOutcome,
  SessionStore,
  SignUpStore,
  StorageFailure,
} from '../../port.ts'
import {
  apiKeys,
  earlierPrograms,
  guestCounts,
  instanceSettings,
  guests,
  identities,
  oauthAuthorizations,
  oauthClients,
  oauthTokens,
  people,
  sessions,
  signUpInvitations,
} from './schema.ts'

// The same code as the SQLite adapter, written against the Postgres builders (ADR 0009). No
// operation uses a transaction, since D1 has none: an operation that writes twice undoes its first
// write when the second fails.

async function attempt<A, E extends { readonly _tag: string } = never>(
  run: () => Promise<Result<A, E>>,
): Promise<Result<A, E | StorageFailure>> {
  try {
    return await run()
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

const rights = (text: string) => text.split(' ').filter((right) => right.length > 0)
const personOf = (row: typeof people.$inferSelect): Person => ({
  ...row,
  theme: THEMES.find((theme) => theme === row.theme) ?? null,
})
const identityIs = ({ provider, subject }: Identity) =>
  and(eq(identities.provider, provider), eq(identities.subject, subject))

function peopleStore(db: PostgresDatabase): PeopleStore {
  const owner = async (identity: Identity) => {
    const [row] = await db
      .select({ personId: identities.personId })
      .from(identities)
      .where(identityIs(identity))
    return row?.personId ?? null
  }
  return {
    create: ({ id, name, at }) =>
      attempt(async () => {
        await db.insert(people).values({ id, name, createdAt: at })
        return ok({ id, name, createdAt: at, deactivatedAt: null, setupEndedAt: null, theme: null })
      }),
    createWithIdentity: ({ id, name, at }, identity) =>
      attempt(async () => {
        const taken = await owner(identity)
        if (taken !== null) return fail({ _tag: 'IdentityTaken', personId: taken })
        await db.insert(people).values({ id, name, createdAt: at })
        const linked = await db
          .insert(identities)
          .values({ ...identity, personId: id, linkedAt: at })
          .onConflictDoNothing()
          .returning({ personId: identities.personId })
        if (linked.length === 0) {
          // Another sign-in took the identity in between: the person created here goes.
          await db.delete(people).where(eq(people.id, id))
          return fail({ _tag: 'IdentityTaken', personId: (await owner(identity)) ?? '' })
        }
        return ok({ id, name, createdAt: at, deactivatedAt: null, setupEndedAt: null, theme: null })
      }),
    get: (personId) =>
      attempt(async () => {
        const [row] = await db.select().from(people).where(eq(people.id, personId))
        return ok(row ? personOf(row) : null)
      }),
    list: () =>
      attempt(async () =>
        ok(
          (await db.select().from(people).orderBy(asc(people.createdAt), asc(people.id))).map(
            personOf,
          ),
        ),
      ),
    rename: (personId, name) =>
      attempt(async () => {
        const updated = await db
          .update(people)
          .set({ name })
          .where(eq(people.id, personId))
          .returning({ id: people.id })
        return ok(updated.length > 0)
      }),
    setTheme: (personId, theme) =>
      attempt(async () => {
        const updated = await db
          .update(people)
          .set({ theme })
          .where(eq(people.id, personId))
          .returning({ id: people.id })
        return ok(updated.length > 0)
      }),
    endSetup: (personId, at) =>
      attempt(async () => {
        await db
          .update(people)
          .set({ setupEndedAt: at })
          .where(and(eq(people.id, personId), isNull(people.setupEndedAt)))
        const [row] = await db.select({ id: people.id }).from(people).where(eq(people.id, personId))
        return ok(row !== undefined)
      }),
    setDeactivated: (personId, at) =>
      attempt(async () => {
        const updated = await db
          .update(people)
          .set({ deactivatedAt: at })
          .where(eq(people.id, personId))
          .returning({ id: people.id })
        return ok(updated.length > 0)
      }),
    owner: (identity) => attempt(async () => ok(await owner(identity))),
    link: (personId, identity, at) =>
      attempt(async () => {
        const linked = await db
          .insert(identities)
          .values({ ...identity, personId, linkedAt: at })
          .onConflictDoNothing()
          .returning({ personId: identities.personId })
        if (linked.length > 0) return ok(undefined)
        return fail({ _tag: 'IdentityTaken', personId: (await owner(identity)) ?? '' })
      }),
    unlink: (personId, identity) =>
      attempt(async () => {
        const all = await db
          .select({ provider: identities.provider, subject: identities.subject })
          .from(identities)
          .where(eq(identities.personId, personId))
        const found = all.some(
          (i) => i.provider === identity.provider && i.subject === identity.subject,
        )
        if (!found) return ok(false)
        if (all.length === 1) return fail({ _tag: 'LastIdentity' })
        await db
          .delete(identities)
          .where(and(identityIs(identity), eq(identities.personId, personId)))
        return ok(true)
      }),
    identities: (personId) =>
      attempt(async () =>
        ok(
          await db
            .select({
              provider: identities.provider,
              subject: identities.subject,
              linkedAt: identities.linkedAt,
            })
            .from(identities)
            .where(eq(identities.personId, personId))
            .orderBy(asc(identities.linkedAt), asc(identities.provider)),
        ),
      ),
    setEmail: (identity, email) =>
      attempt(async () => {
        await db
          .update(identities)
          .set({ email: email === null ? null : email.toLowerCase() })
          .where(identityIs(identity))
        return ok(undefined)
      }),
    byEmail: (email) =>
      attempt(async () => {
        const rows = await db
          .selectDistinct({ personId: identities.personId })
          .from(identities)
          .where(eq(identities.email, email.toLowerCase()))
          .orderBy(asc(identities.personId))
        return ok(rows.map((row) => row.personId))
      }),
    byProvider: (provider) =>
      attempt(async () =>
        ok(
          await db
            .select({
              provider: identities.provider,
              subject: identities.subject,
              personId: identities.personId,
            })
            .from(identities)
            .where(eq(identities.provider, provider))
            .orderBy(asc(identities.subject)),
        ),
      ),
    erase: (personId) =>
      attempt(async () => {
        // The rows that name the person go before the person, so a failure half way leaves the
        // person, whose erasure runs again.
        await db.delete(oauthTokens).where(eq(oauthTokens.personId, personId))
        await db.delete(oauthAuthorizations).where(eq(oauthAuthorizations.personId, personId))
        await db.delete(apiKeys).where(eq(apiKeys.personId, personId))
        await db.delete(earlierPrograms).where(eq(earlierPrograms.personId, personId))
        await db.delete(sessions).where(eq(sessions.personId, personId))
        await db.delete(identities).where(eq(identities.personId, personId))
        await db.delete(people).where(eq(people.id, personId))
        return ok(undefined)
      }),
  }
}

function sessionStore(db: PostgresDatabase): SessionStore {
  return {
    open: (session) =>
      attempt(async () => {
        await db.insert(sessions).values(session)
        return ok(undefined)
      }),
    find: (tokenHash, now) =>
      attempt(async () => {
        const [row] = await db
          .select({ personId: sessions.personId, signedInAt: sessions.signedInAt })
          .from(sessions)
          .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
        return ok(row ?? null)
      }),
    close: (tokenHash) =>
      attempt(async () => {
        await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash))
        return ok(undefined)
      }),
    closeAll: (personId) =>
      attempt(async () => {
        await db.delete(sessions).where(eq(sessions.personId, personId))
        return ok(undefined)
      }),
  }
}

/** The key `id` of the person, not revoked. */
const liveKey = (personId: string, id: string) =>
  and(eq(apiKeys.id, id), eq(apiKeys.personId, personId), isNull(apiKeys.revokedAt))

function apiKeyStore(db: PostgresDatabase): ApiKeyStore {
  return {
    create: (key) =>
      attempt(async () => {
        await db.insert(apiKeys).values({ ...key, rights: key.rights.join(' ') })
        return ok(undefined)
      }),
    find: (tokenHash, now) =>
      attempt(async () => {
        const [row] = await db
          .select({ id: apiKeys.id, personId: apiKeys.personId, rights: apiKeys.rights })
          .from(apiKeys)
          .where(
            and(
              eq(apiKeys.tokenHash, tokenHash),
              isNull(apiKeys.revokedAt),
              or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
            ),
          )
        return ok(row ? { ...row, rights: rights(row.rights) } : null)
      }),
    list: (personId) =>
      attempt(async () => {
        const rows = await db
          .select({
            id: apiKeys.id,
            name: apiKeys.name,
            rights: apiKeys.rights,
            createdAt: apiKeys.createdAt,
            expiresAt: apiKeys.expiresAt,
          })
          .from(apiKeys)
          .where(and(eq(apiKeys.personId, personId), isNull(apiKeys.revokedAt)))
          .orderBy(asc(apiKeys.createdAt), asc(apiKeys.id))
        return ok(rows.map((row) => ({ ...row, rights: rights(row.rights) })))
      }),
    rename: (personId, id, name) =>
      attempt(async () => {
        const updated = await db
          .update(apiKeys)
          .set({ name })
          .where(liveKey(personId, id))
          .returning({ id: apiKeys.id })
        return ok(updated.length > 0)
      }),
    revoke: (personId, id, at) =>
      attempt(async () => {
        const updated = await db
          .update(apiKeys)
          .set({ revokedAt: at })
          .where(liveKey(personId, id))
          .returning({ id: apiKeys.id })
        return ok(updated.length > 0)
      }),
  }
}

function earlierProgramStore(db: PostgresDatabase): EarlierProgramStore {
  return {
    list: (personId) =>
      attempt(async () => {
        const rows = await db
          .select({
            program: earlierPrograms.program,
            name: earlierPrograms.name,
            rights: earlierPrograms.rights,
          })
          .from(earlierPrograms)
          .where(eq(earlierPrograms.personId, personId))
          .orderBy(asc(earlierPrograms.program))
        return ok(rows.map((row) => ({ ...row, rights: rights(row.rights) })))
      }),
    forget: (personId) =>
      attempt(async () => {
        await db.delete(earlierPrograms).where(eq(earlierPrograms.personId, personId))
        return ok(undefined)
      }),
  }
}

function guestStore(db: PostgresDatabase): GuestStore {
  return {
    create: ({ id, secretHash, at }) =>
      attempt(async () => {
        await db.insert(guests).values({ id, secretHash, createdAt: at })
        return ok(undefined)
      }),
    verify: (id, secretHash) =>
      attempt(async () => {
        const [row] = await db
          .select({ id: guests.id })
          .from(guests)
          .where(and(eq(guests.id, id), eq(guests.secretHash, secretHash)))
        return ok(row !== undefined)
      }),
    delete: (id) =>
      attempt(async () => {
        await db.delete(guests).where(eq(guests.id, id))
        return ok(undefined)
      }),
    markActive: (id, at) =>
      attempt(async () => {
        await db.update(guests).set({ activeAt: at }).where(eq(guests.id, id))
        return ok(undefined)
      }),
    idle: (before, limit) =>
      attempt(async () => {
        const last = sql`coalesce(${guests.activeAt}, ${guests.createdAt})`
        const rows = await db
          .select({ id: guests.id })
          .from(guests)
          .where(
            or(
              lte(guests.activeAt, before),
              and(isNull(guests.activeAt), lte(guests.createdAt, before)),
            ),
          )
          .orderBy(asc(last), asc(guests.id))
          .limit(limit)
        return ok(rows.map((row) => row.id))
      }),
    count: (keys, day, limit) =>
      attempt(async () => {
        // Each key counts only below the limit, in one statement; when a later key refuses, the
        // keys already counted give their message back.
        const counted: string[] = []
        for (const key of keys) {
          const [row] = await db
            .insert(guestCounts)
            .values({ key, day, count: 1 })
            .onConflictDoUpdate({
              target: [guestCounts.key, guestCounts.day],
              set: { count: sql`${guestCounts.count} + 1` },
              setWhere: lt(guestCounts.count, limit),
            })
            .returning({ count: guestCounts.count })
          if (row === undefined || row.count > limit) {
            if (counted.length > 0) {
              await db
                .update(guestCounts)
                .set({ count: sql`${guestCounts.count} - 1` })
                .where(and(inArray(guestCounts.key, counted), eq(guestCounts.day, day)))
            }
            return ok(false)
          }
          counted.push(key)
        }
        return ok(true)
      }),
    forgetCountsBefore: (day) =>
      attempt(async () => {
        await db.delete(guestCounts).where(lt(guestCounts.day, day))
        return ok(undefined)
      }),
  }
}

function oauthStore(db: PostgresDatabase): OAuthStore {
  const authorization = {
    id: oauthAuthorizations.id,
    clientId: oauthAuthorizations.clientId,
    redirectUri: oauthAuthorizations.redirectUri,
    codeChallenge: oauthAuthorizations.codeChallenge,
    rights: oauthAuthorizations.rights,
    state: oauthAuthorizations.state,
    expiresAt: oauthAuthorizations.expiresAt,
  }
  const familyOf = async (hash: string) => {
    const [row] = await db
      .select({ family: oauthTokens.family })
      .from(oauthTokens)
      .where(eq(oauthTokens.tokenHash, hash))
    return row?.family ?? null
  }
  return {
    register: (client) =>
      attempt(async () => {
        await db.insert(oauthClients).values({ ...client, redirectUris: [...client.redirectUris] })
        return ok(undefined)
      }),
    client: (id) =>
      attempt(async () => {
        const [row] = await db.select().from(oauthClients).where(eq(oauthClients.id, id))
        return ok(row ?? null)
      }),
    request: (request) =>
      attempt(async () => {
        await db
          .insert(oauthAuthorizations)
          .values({ ...request, rights: request.rights.join(' ') })
        return ok(undefined)
      }),
    pending: (id, now) =>
      attempt(async () => {
        const [row] = await db
          .select(authorization)
          .from(oauthAuthorizations)
          .where(
            and(
              eq(oauthAuthorizations.id, id),
              isNull(oauthAuthorizations.codeHash),
              gt(oauthAuthorizations.expiresAt, now),
            ),
          )
        return ok(row ? { ...row, rights: rights(row.rights) } : null)
      }),
    approve: (id, personId, codeHash, now) =>
      attempt(async () => {
        const updated = await db
          .update(oauthAuthorizations)
          .set({ personId, codeHash })
          .where(
            and(
              eq(oauthAuthorizations.id, id),
              isNull(oauthAuthorizations.codeHash),
              gt(oauthAuthorizations.expiresAt, now),
            ),
          )
          .returning({ id: oauthAuthorizations.id })
        return ok(updated.length > 0)
      }),
    deny: (id) =>
      attempt(async () => {
        await db.delete(oauthAuthorizations).where(eq(oauthAuthorizations.id, id))
        return ok(undefined)
      }),
    redeem: (codeHash, now) =>
      attempt(async () => {
        const [row] = await db
          .delete(oauthAuthorizations)
          .where(eq(oauthAuthorizations.codeHash, codeHash))
          .returning({ ...authorization, personId: oauthAuthorizations.personId })
        if (row === undefined || row.personId === null || row.expiresAt <= now) return ok(null)
        return ok({ ...row, personId: row.personId, rights: rights(row.rights) })
      }),
    issue: ({ family, grant, accessHash, accessExpiresAt, refreshHash, refreshExpiresAt }) =>
      attempt(async () => {
        const common = {
          family,
          clientId: grant.clientId,
          personId: grant.personId,
          rights: grant.rights.join(' '),
        }
        await db.insert(oauthTokens).values([
          { ...common, tokenHash: accessHash, kind: 'access', expiresAt: accessExpiresAt },
          { ...common, tokenHash: refreshHash, kind: 'refresh', expiresAt: refreshExpiresAt },
        ])
        return ok(undefined)
      }),
    access: (hash, now) =>
      attempt(async () => {
        const [row] = await db
          .select({
            clientId: oauthTokens.clientId,
            personId: oauthTokens.personId,
            rights: oauthTokens.rights,
          })
          .from(oauthTokens)
          .where(
            and(
              eq(oauthTokens.tokenHash, hash),
              eq(oauthTokens.kind, 'access'),
              gt(oauthTokens.expiresAt, now),
            ),
          )
        return ok(row ? { ...row, rights: rights(row.rights) } : null)
      }),
    refresh: (hash, now) =>
      attempt<RefreshOutcome>(async () => {
        const [used] = await db
          .update(oauthTokens)
          .set({ usedAt: now })
          .where(
            and(
              eq(oauthTokens.tokenHash, hash),
              eq(oauthTokens.kind, 'refresh'),
              isNull(oauthTokens.usedAt),
              gt(oauthTokens.expiresAt, now),
            ),
          )
          .returning({
            family: oauthTokens.family,
            clientId: oauthTokens.clientId,
            personId: oauthTokens.personId,
            rights: oauthTokens.rights,
          })
        if (used) {
          // The family's earlier access tokens end with the rotation.
          await db
            .delete(oauthTokens)
            .where(and(eq(oauthTokens.family, used.family), eq(oauthTokens.kind, 'access')))
          return ok({ kind: 'rotated', grant: { ...used, rights: rights(used.rights) } })
        }
        const [known] = await db
          .select({ family: oauthTokens.family, usedAt: oauthTokens.usedAt })
          .from(oauthTokens)
          .where(and(eq(oauthTokens.tokenHash, hash), eq(oauthTokens.kind, 'refresh')))
        if (known?.usedAt) {
          await db.delete(oauthTokens).where(eq(oauthTokens.family, known.family))
          return ok({ kind: 'reused' })
        }
        return ok({ kind: 'unknown' })
      }),
    revoke: (hash) =>
      attempt(async () => {
        const family = await familyOf(hash)
        if (family !== null) await db.delete(oauthTokens).where(eq(oauthTokens.family, family))
        return ok(undefined)
      }),
    signedIn: (personId, now) =>
      attempt(async () => {
        const rows = await db
          .select({
            clientId: oauthTokens.clientId,
            name: oauthClients.name,
            rights: oauthTokens.rights,
          })
          .from(oauthTokens)
          .innerJoin(oauthClients, eq(oauthClients.id, oauthTokens.clientId))
          .where(
            and(
              eq(oauthTokens.personId, personId),
              isNull(oauthTokens.usedAt),
              gt(oauthTokens.expiresAt, now),
            ),
          )
          .orderBy(asc(oauthClients.name), asc(oauthTokens.clientId))
        const programs = new Map<string, { clientId: string; name: string; rights: Set<string> }>()
        for (const row of rows) {
          const program = programs.get(row.clientId) ?? { ...row, rights: new Set<string>() }
          for (const right of rights(row.rights)) program.rights.add(right)
          programs.set(row.clientId, program)
        }
        return ok(
          [...programs.values()].map((it) => ({ ...it, rights: [...it.rights].toSorted() })),
        )
      }),
    signOut: (personId, clientId) =>
      attempt(async () => {
        const ended = await db
          .delete(oauthTokens)
          .where(and(eq(oauthTokens.personId, personId), eq(oauthTokens.clientId, clientId)))
          .returning({ hash: oauthTokens.tokenHash })
        return ok(ended.length > 0)
      }),
  }
}

const SIGN_UP = 'sign_up'

function signUpStore(db: PostgresDatabase): SignUpStore {
  return {
    mode: () =>
      attempt(async () => {
        const [row] = await db
          .select({ value: instanceSettings.value })
          .from(instanceSettings)
          .where(eq(instanceSettings.name, SIGN_UP))
        const mode = SIGN_UP_MODES.find((m) => m === row?.value)
        return ok<SignUpMode>(mode ?? DEFAULT_SIGN_UP_MODE)
      }),
    setMode: (mode, at) =>
      attempt(async () => {
        await db
          .insert(instanceSettings)
          .values({ name: SIGN_UP, value: mode, changedAt: at })
          .onConflictDoUpdate({
            target: instanceSettings.name,
            set: { value: mode, changedAt: at },
          })
        return ok(undefined)
      }),
    invite: ({ email, invitedBy, invitedAt }) =>
      attempt(async () => {
        await db
          .insert(signUpInvitations)
          .values({ email: email.toLowerCase(), invitedBy, invitedAt })
          .onConflictDoNothing()
        return ok(undefined)
      }),
    withdraw: (email) =>
      attempt(async () => {
        await db.delete(signUpInvitations).where(eq(signUpInvitations.email, email.toLowerCase()))
        return ok(undefined)
      }),
    invited: (email) =>
      attempt(async () => {
        const [row] = await db
          .select({ email: signUpInvitations.email })
          .from(signUpInvitations)
          .where(eq(signUpInvitations.email, email.toLowerCase()))
        return ok(row !== undefined)
      }),
    invitations: () =>
      attempt(async () =>
        ok(await db.select().from(signUpInvitations).orderBy(asc(signUpInvitations.email))),
      ),
  }
}

/** Every store of the authentication module on Postgres. */
export function postgresAuthStores(db: PostgresDatabase): AuthStores {
  return {
    people: peopleStore(db),
    sessions: sessionStore(db),
    apiKeys: apiKeyStore(db),
    earlierPrograms: earlierProgramStore(db),
    guests: guestStore(db),
    oauth: oauthStore(db),
    signUp: signUpStore(db),
  }
}
