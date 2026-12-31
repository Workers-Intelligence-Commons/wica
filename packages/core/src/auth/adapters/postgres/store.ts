import { isLanguage } from '@workers-intelligence-commons/wica-client/api'
import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { fail, ok, type Result } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { Basis, OAuthTokens } from '../../port.ts'
import {
  DEFAULT_SIGN_UP_MODE,
  SIGN_UP_MODES,
  type SignUpMode,
  TEXT_SIZES,
  THEMES,
  GUEST_PROVIDER,
} from '../../port.ts'
import type {
  AccessStore,
  ApiKeyStore,
  EarlierProgramStore,
  EmailTaken,
  AuthStores,
  GuestStore,
  Identity,
  IdentityTaken,
  NewPerson,
  OAuthGrant,
  OAuthStore,
  Passkey,
  PasskeyStore,
  PasswordStore,
  PeopleStore,
  Person,
  RefreshOutcome,
  Removal,
  ScimUserStore,
  SessionStore,
  SignInProof,
  SignInProofStore,
  Rate,
  SignInTryStore,
  SignUpStore,
  StorageFailure,
  WayInStore,
} from '../../port.ts'
import {
  accountRequests,
  apiKeys,
  earlierPrograms,
  guestCounts,
  instanceSettings,
  guests,
  identities,
  oauthAuthorizations,
  oauthClients,
  oauthTokens,
  passkeys,
  passwords,
  people,
  scimUsers,
  sessions,
  signInProofs,
  signInTries,
  signUpInvitations,
} from './schema.ts'

// The same promises as the SQLite adapter, written against the Postgres builders (ADR 0009). What
// makes an access and what ends one each hold the row of the person while they write, so one is
// wholly before the other.

async function attempt<A, E extends { readonly _tag: string } = never>(
  run: () => Promise<Result<A, E>>,
): Promise<Result<A, E | StorageFailure>> {
  try {
    return await run()
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

type Tx = Pick<PostgresDatabase, 'select' | 'insert' | 'update' | 'delete'>

/**
 * Runs `work` once everything else that makes or ends an access of the person is done. The person's
 * row is read again under the lock, so `work` sees what the others wrote.
 */
const inTurn = <A>(
  db: PostgresDatabase,
  personId: string,
  work: (tx: Tx) => Promise<A>,
): Promise<A> =>
  db.transaction(async (tx) => {
    await tx.select({ id: people.id }).from(people).where(eq(people.id, personId)).for('update')
    return work(tx)
  })

/** Whether the person has access and `from` still holds; a link it names is used up. */
async function holds(tx: Tx, personId: string, from: Basis | null = null): Promise<boolean> {
  const [person] = await tx
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.id, personId), isNull(people.deactivatedAt)))
  if (person === undefined) return false
  switch (from?.kind) {
    case undefined:
      return true
    case 'session': {
      // Closing a session alone holds no person: its row is held instead.
      const found = await tx
        .select({ id: sessions.tokenHash })
        .from(sessions)
        .where(and(eq(sessions.tokenHash, from.tokenHash), eq(sessions.personId, personId)))
        .for('update')
      return found.length > 0
    }
    case 'passkey': {
      const found = await tx
        .select({ id: passkeys.id })
        .from(passkeys)
        .where(and(eq(passkeys.id, from.id), eq(passkeys.personId, personId)))
      return found.length > 0
    }
    case 'password': {
      const found = await tx
        .select({ id: passwords.personId })
        .from(passwords)
        .where(and(eq(passwords.personId, personId), eq(passwords.hash, from.hash)))
      return found.length > 0
    }
    case 'link': {
      const used = await tx
        .delete(signInProofs)
        .where(stillServes(from.hash, ['enter'], from.now))
        .returning({ id: signInProofs.hash })
      return used.length > 0
    }
  }
}

const proofsOf = (tx: Tx, personId: string) =>
  or(
    eq(signInProofs.personId, personId),
    inArray(
      signInProofs.email,
      tx.select({ email: people.email }).from(people).where(eq(people.id, personId)),
    ),
  )

const rights = (text: string) => text.split(' ').filter((right) => right.length > 0)
const personOf = (row: typeof people.$inferSelect): Person => ({
  ...row,
  theme: THEMES.find((theme) => theme === row.theme) ?? null,
  language: isLanguage(row.language) ? row.language : 'system',
  systemLanguage: isLanguage(row.systemLanguage) ? row.systemLanguage : null,
  textSize: TEXT_SIZES.find((size) => size === row.textSize) ?? null,
  deactivatedBy: row.deactivatedBy === 'sso' ? 'sso' : row.deactivatedAt === null ? null : 'scim',
})
const identityIs = ({ provider, subject }: Identity) =>
  and(eq(identities.provider, provider), eq(identities.subject, subject))

/** The people who are guests: known as one, and by no account. */
const guestIds = (db: PostgresDatabase) =>
  db
    .select({ id: identities.personId })
    .from(identities)
    .groupBy(identities.personId)
    .having(sql`count(*) = 1 and min(${identities.provider}) = ${GUEST_PROVIDER}`)

function peopleStore(db: PostgresDatabase): PeopleStore {
  const owner = async (identity: Identity) => {
    const [row] = await db
      .select({ personId: identities.personId })
      .from(identities)
      .where(identityIs(identity))
    return row?.personId ?? null
  }
  /** The new person, or `undefined` when someone else has the address. */
  const insert = async ({ id, name, email, at }: NewPerson) => {
    const [row] = await db
      .insert(people)
      .values({ id, name, email: email?.toLowerCase() ?? null, createdAt: at })
      .onConflictDoNothing({ target: people.email })
      .returning()
    return row && personOf(row)
  }
  const isGuest = async (personId: string) => {
    const rows = await db
      .select({ provider: identities.provider })
      .from(identities)
      .where(eq(identities.personId, personId))
    return rows.length === 1 && rows[0]?.provider === GUEST_PROVIDER
  }
  return {
    create: (person) =>
      attempt<Person, EmailTaken>(async () => {
        const created = await insert(person)
        return created ? ok(created) : fail({ _tag: 'EmailTaken' })
      }),
    createWithIdentity: (person, identity) =>
      attempt<Person, IdentityTaken | EmailTaken>(async () => {
        const taken = await owner(identity)
        if (taken !== null) return fail({ _tag: 'IdentityTaken', personId: taken })
        const created = await insert(person)
        if (!created) return fail({ _tag: 'EmailTaken' })
        const linked = await db
          .insert(identities)
          .values({ ...identity, personId: person.id, linkedAt: person.at })
          .onConflictDoNothing()
          .returning({ personId: identities.personId })
        if (linked.length === 0) {
          // Another sign-in took the identity in between: the person created here goes.
          await db.delete(people).where(eq(people.id, person.id))
          return fail({ _tag: 'IdentityTaken', personId: (await owner(identity)) ?? '' })
        }
        return ok(created)
      }),
    get: (personId) =>
      attempt(async () => {
        const [row] = await db.select().from(people).where(eq(people.id, personId))
        return ok(row ? personOf(row) : null)
      }),
    list: () =>
      attempt(async () =>
        ok(
          (
            await db
              .select()
              .from(people)
              .where(notInArray(people.id, guestIds(db)))
              .orderBy(asc(people.createdAt), asc(people.id))
          ).map(personOf),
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
    show: (personId, display) =>
      attempt(async () => {
        const updated = await db
          .update(people)
          .set(display)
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
    setDeactivated: (personId, left, unlessAfter) =>
      attempt(async () => {
        const updated = await db
          .update(people)
          .set({ deactivatedAt: left?.at ?? null, deactivatedBy: left?.by ?? null })
          .where(
            and(
              eq(people.id, personId),
              unlessAfter === undefined
                ? undefined
                : or(isNull(people.deactivatedAt), lte(people.deactivatedAt, unlessAfter)),
            ),
          )
          .returning({ id: people.id })
        return ok(updated.length > 0)
      }),
    isGuest: (personId) => attempt(async () => ok(await isGuest(personId))),
    adopt: ({ id, name, email, at }, identity) =>
      attempt<void, IdentityTaken | EmailTaken>(async () => {
        const taken = await owner(identity)
        if (taken !== null) return fail({ _tag: 'IdentityTaken', personId: taken })
        const address = email?.toLowerCase() ?? null
        const holders =
          address === null
            ? []
            : await db.select({ id: people.id }).from(people).where(eq(people.email, address))
        if (holders.some((holder) => holder.id !== id)) return fail({ _tag: 'EmailTaken' })
        const [before] = await db.select().from(people).where(eq(people.id, id))
        if (before === undefined) throw new Error('the guest is gone')
        await db.update(people).set({ name, email: address }).where(eq(people.id, id))
        const back = () =>
          db.update(people).set({ name: before.name, email: before.email }).where(eq(people.id, id))
        try {
          // The way in comes last: with it the person has an account.
          const linked = await db
            .insert(identities)
            .values({ ...identity, personId: id, linkedAt: at })
            .onConflictDoNothing()
            .returning({ personId: identities.personId })
          if (linked.length > 0) return ok(undefined)
        } catch (cause) {
          await back()
          throw cause
        }
        await back()
        return fail({ _tag: 'IdentityTaken', personId: (await owner(identity)) ?? '' })
      }),
    release: (personId) =>
      attempt(async () => {
        await db
          .delete(identities)
          .where(and(eq(identities.personId, personId), ne(identities.provider, GUEST_PROVIDER)))
        await db.update(people).set({ email: null }).where(eq(people.id, personId))
        return ok(undefined)
      }),
    owner: (identity) => attempt(async () => ok(await owner(identity))),
    tie: (personId, identity, link) =>
      attempt(async () => {
        const done = await inTurn(db, personId, async (tx) => {
          const serves = and(
            stillServes(link.hash, ['tie'], link.now),
            eq(signInProofs.personId, personId),
          )
          const [held] = await tx
            .select({ id: signInProofs.hash })
            .from(signInProofs)
            .where(serves)
            .for('update')
          if (held === undefined) return 'ended'
          const linked = await tx
            .insert(identities)
            .values({ ...identity, personId, linkedAt: link.now })
            .onConflictDoNothing()
            .returning({ id: identities.personId })
          if (linked.length === 0) return 'taken'
          await tx
            .delete(signInProofs)
            .where(and(eq(signInProofs.kind, 'tie'), eq(signInProofs.personId, personId)))
          return 'tied'
        })
        return done === 'taken'
          ? fail({ _tag: 'IdentityTaken', personId: (await owner(identity)) ?? '' })
          : ok(done === 'tied')
      }),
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
    toAsk: (provider, now, limit) =>
      attempt(async () =>
        ok(
          await db
            .select({
              provider: identities.provider,
              subject: identities.subject,
              personId: identities.personId,
            })
            .from(identities)
            .innerJoin(people, eq(people.id, identities.personId))
            .where(
              and(
                eq(identities.provider, provider),
                isNull(people.deactivatedAt),
                lte(identities.askAgainAt, now),
              ),
            )
            .orderBy(asc(identities.askAgainAt), asc(identities.subject))
            .limit(limit),
        ),
      ),
    unknownTo: (provider, before, cut = false) =>
      attempt(async () => {
        const known = db
          .select({ id: identities.personId })
          .from(identities)
          .where(eq(identities.provider, provider))
        const rows = await db
          .select()
          .from(people)
          .where(
            and(
              lt(people.createdAt, before),
              or(isNull(people.deactivatedAt), cut ? eq(people.deactivatedBy, 'sso') : undefined),
              notInArray(people.id, known),
              notInArray(people.id, guestIds(db)),
            ),
          )
          .orderBy(asc(people.createdAt), asc(people.id))
        return ok(rows.map(personOf))
      }),
    askAgain: (identity, at) =>
      attempt(async () => {
        await db.update(identities).set({ askAgainAt: at }).where(identityIs(identity))
        return ok(undefined)
      }),
    setEmail: (personId, email, from) =>
      attempt<boolean, EmailTaken>(async () => {
        const address = email.toLowerCase()
        const others = db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.email, address), ne(people.id, personId)))
        if ((await others).length > 0) return fail({ _tag: 'EmailTaken' })
        try {
          return ok(
            await inTurn(db, personId, async (tx) => {
              if (from && !(await holds(tx, personId, from))) return false
              await tx.update(people).set({ email: address }).where(eq(people.id, personId))
              return true
            }),
          )
        } catch (cause) {
          // Someone confirmed the same address in between.
          if ((await others).length > 0) return fail({ _tag: 'EmailTaken' })
          throw cause
        }
      }),
    byEmail: (email) =>
      attempt(async () => {
        const [row] = await db
          .select({ id: people.id })
          .from(people)
          .where(eq(people.email, email.toLowerCase()))
        return ok(row?.id ?? null)
      }),
    erase: (personId) =>
      attempt(async () => {
        await inTurn(db, personId, async (tx) => {
          await tx.delete(oauthTokens).where(eq(oauthTokens.personId, personId))
          await tx.delete(oauthAuthorizations).where(eq(oauthAuthorizations.personId, personId))
          await tx.delete(apiKeys).where(eq(apiKeys.personId, personId))
          await tx.delete(earlierPrograms).where(eq(earlierPrograms.personId, personId))
          await tx.delete(sessions).where(eq(sessions.personId, personId))
          await tx.delete(signInProofs).where(eq(signInProofs.personId, personId))
          await tx.delete(passkeys).where(eq(passkeys.personId, personId))
          await tx.delete(passwords).where(eq(passwords.personId, personId))
          await tx.delete(scimUsers).where(eq(scimUsers.personId, personId))
          await tx.delete(guests).where(eq(guests.personId, personId))
          await tx.delete(identities).where(eq(identities.personId, personId))
          await tx.delete(people).where(eq(people.id, personId))
        })
        return ok(undefined)
      }),
  }
}

function sessionStore(db: PostgresDatabase): SessionStore {
  return {
    open: (session, from) =>
      attempt(async () =>
        ok(
          await inTurn(db, session.personId, async (tx) => {
            if (!(await holds(tx, session.personId, from))) return false
            await tx.insert(sessions).values(session)
            return true
          }),
        ),
      ),
    find: (tokenHash, now) =>
      attempt(async () => {
        const [row] = await db
          .select({
            personId: sessions.personId,
            signedInAt: sessions.signedInAt,
            passkeyId: sessions.passkeyId,
          })
          .from(sessions)
          .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
        return ok(row ?? null)
      }),
    list: (personId, now) =>
      attempt(async () =>
        ok(
          await db
            .select({
              tokenHash: sessions.tokenHash,
              signedInAt: sessions.signedInAt,
              passkeyId: sessions.passkeyId,
            })
            .from(sessions)
            .where(and(eq(sessions.personId, personId), gt(sessions.expiresAt, now)))
            .orderBy(asc(sessions.signedInAt), asc(sessions.tokenHash)),
        ),
      ),
    close: (tokenHash) =>
      attempt(async () => {
        const [closed] = await db
          .delete(sessions)
          .where(eq(sessions.tokenHash, tokenHash))
          .returning({ personId: sessions.personId })
        return ok(closed?.personId ?? null)
      }),
    closeAll: (personId) =>
      attempt(async () => {
        await inTurn(db, personId, (tx) =>
          tx.delete(sessions).where(eq(sessions.personId, personId)),
        )
        return ok(undefined)
      }),
  }
}

/** The key `id` of the person, not revoked. */
const liveKey = (personId: string, id: string) =>
  and(eq(apiKeys.id, id), eq(apiKeys.personId, personId), isNull(apiKeys.revokedAt))

function apiKeyStore(db: PostgresDatabase): ApiKeyStore {
  return {
    create: (key, from) =>
      attempt(async () =>
        ok(
          await inTurn(db, key.personId, async (tx) => {
            if (!(await holds(tx, key.personId, from))) return false
            await tx.insert(apiKeys).values({ ...key, rights: key.rights.join(' ') })
            return true
          }),
        ),
      ),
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
            apiKeyId: earlierPrograms.apiKeyId,
            oauthClientId: earlierPrograms.oauthClientId,
            name: earlierPrograms.name,
            rights: earlierPrograms.rights,
          })
          .from(earlierPrograms)
          .where(eq(earlierPrograms.personId, personId))
          .orderBy(asc(earlierPrograms.apiKeyId), asc(earlierPrograms.oauthClientId))
        return ok(
          rows.map(({ apiKeyId, oauthClientId, name, rights: held }) => ({
            program: apiKeyId === null ? `client:${oauthClientId}` : `key:${apiKeyId}`,
            name,
            rights: rights(held),
          })),
        )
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
    create: ({ id, personId, secretHash, at }) =>
      attempt(async () => {
        await db.insert(guests).values({ id, personId, secretHash, createdAt: at })
        return ok(undefined)
      }),
    verify: (id, secretHash) =>
      attempt(async () => {
        const [row] = await db
          .select({ personId: guests.personId })
          .from(guests)
          .where(
            and(
              eq(guests.id, id),
              eq(guests.secretHash, secretHash),
              inArray(guests.personId, guestIds(db)),
            ),
          )
        return ok(row?.personId ?? null)
      }),
    delete: (personId) =>
      attempt(async () => {
        await db.delete(guests).where(eq(guests.personId, personId))
        return ok(undefined)
      }),
    markActive: (personId, at) =>
      attempt(async () => {
        await db.update(guests).set({ activeAt: at }).where(eq(guests.personId, personId))
        return ok(undefined)
      }),
    idle: (before, limit) =>
      attempt(async () => {
        const last = sql`coalesce(${guests.activeAt}, ${guests.createdAt})`
        const rows = await db
          .select({ personId: guests.personId })
          .from(guests)
          .where(
            and(
              inArray(guests.personId, guestIds(db)),
              or(
                lte(guests.activeAt, before),
                and(isNull(guests.activeAt), lte(guests.createdAt, before)),
              ),
            ),
          )
          .orderBy(asc(last), asc(guests.id))
          .limit(limit)
        return ok(rows.map((row) => row.personId))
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
    giveBack: (key, day) =>
      attempt(async () => {
        await db
          .update(guestCounts)
          .set({ count: sql`${guestCounts.count} - 1` })
          .where(and(eq(guestCounts.key, key), eq(guestCounts.day, day), gt(guestCounts.count, 0)))
        return ok(undefined)
      }),
    forgetCountsBefore: (day) =>
      attempt(async () => {
        await db.delete(guestCounts).where(lt(guestCounts.day, day))
        return ok(undefined)
      }),
  }
}

const give = (
  tx: Tx,
  family: string,
  { clientId, personId, rights: given }: OAuthGrant,
  { accessHash, accessExpiresAt, refreshHash, refreshExpiresAt }: OAuthTokens,
) => {
  const common = { family, clientId, personId, rights: given.join(' ') }
  return tx.insert(oauthTokens).values([
    { ...common, tokenHash: accessHash, kind: 'access', expiresAt: accessExpiresAt },
    { ...common, tokenHash: refreshHash, kind: 'refresh', expiresAt: refreshExpiresAt },
  ])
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
  /** The people who have access: a program acts for nobody else. */
  const withAccess = db.select({ id: people.id }).from(people).where(isNull(people.deactivatedAt))
  const approved = async (codeHash: string, now: Date) => {
    const [row] = await db
      .select({ ...authorization, personId: oauthAuthorizations.personId })
      .from(oauthAuthorizations)
      .where(
        and(
          eq(oauthAuthorizations.codeHash, codeHash),
          gt(oauthAuthorizations.expiresAt, now),
          inArray(oauthAuthorizations.personId, withAccess),
        ),
      )
    return row === undefined || row.personId === null
      ? null
      : { ...row, personId: row.personId, rights: rights(row.rights) }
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
    approve: (id, personId, codeHash, now, from) =>
      attempt(async () =>
        ok(
          await inTurn(db, personId, async (tx) => {
            if (!(await holds(tx, personId, from))) return false
            const updated = await tx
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
            return updated.length > 0
          }),
        ),
      ),
    deny: (id) =>
      attempt(async () => {
        await db.delete(oauthAuthorizations).where(eq(oauthAuthorizations.id, id))
        return ok(undefined)
      }),
    approved: (codeHash, now) => attempt(async () => ok(await approved(codeHash, now))),
    exchange: (codeHash, family, tokens, now) =>
      attempt(async () => {
        const found = await approved(codeHash, now)
        if (found === null) return ok(null)
        const { clientId, personId, rights: given } = found
        const grant = { clientId, personId, rights: given }
        return ok(
          await inTurn(db, personId, async (tx) => {
            if (!(await holds(tx, personId))) return null
            const taken = await tx
              .delete(oauthAuthorizations)
              .where(eq(oauthAuthorizations.codeHash, codeHash))
              .returning({ id: oauthAuthorizations.id })
            if (taken.length === 0) return null
            await give(tx, family, grant, tokens)
            return grant
          }),
        )
      }),
    issue: ({ family, grant, ...tokens }) =>
      attempt(async () => {
        await give(db, family, grant, tokens)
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
              inArray(oauthTokens.personId, withAccess),
            ),
          )
        return ok(row ? { ...row, rights: rights(row.rights) } : null)
      }),
    refresh: (hash, clientId, tokens, now) =>
      attempt<RefreshOutcome>(async () => {
        const [known] = await db
          .select({ family: oauthTokens.family, personId: oauthTokens.personId })
          .from(oauthTokens)
          .where(
            and(
              eq(oauthTokens.tokenHash, hash),
              eq(oauthTokens.kind, 'refresh'),
              eq(oauthTokens.clientId, clientId),
            ),
          )
        if (known === undefined) return ok({ kind: 'unknown' })
        const { family, personId } = known
        return ok(
          await inTurn(db, personId, async (tx): Promise<RefreshOutcome> => {
            const [used] = await tx
              .update(oauthTokens)
              .set({ usedAt: now })
              .where(
                and(
                  eq(oauthTokens.tokenHash, hash),
                  isNull(oauthTokens.usedAt),
                  gt(oauthTokens.expiresAt, now),
                  inArray(oauthTokens.personId, withAccess),
                ),
              )
              .returning({ rights: oauthTokens.rights })
            if (used) {
              // The family's earlier access tokens end with the rotation.
              await tx
                .delete(oauthTokens)
                .where(and(eq(oauthTokens.family, family), eq(oauthTokens.kind, 'access')))
              const grant = { clientId, personId, rights: rights(used.rights) }
              await give(tx, family, grant, tokens)
              return { kind: 'rotated', grant }
            }
            const again = await tx
              .select({ family: oauthTokens.family })
              .from(oauthTokens)
              .where(and(eq(oauthTokens.tokenHash, hash), isNotNull(oauthTokens.usedAt)))
            if (again.length === 0) return { kind: 'unknown' }
            await tx.delete(oauthTokens).where(eq(oauthTokens.family, family))
            return { kind: 'reused' }
          }),
        )
      }),
    revoke: (hash) =>
      attempt(async () => {
        const [found] = await db
          .select({ family: oauthTokens.family, personId: oauthTokens.personId })
          .from(oauthTokens)
          .where(eq(oauthTokens.tokenHash, hash))
        if (found !== undefined)
          await inTurn(db, found.personId, (tx) =>
            tx.delete(oauthTokens).where(eq(oauthTokens.family, found.family)),
          )
        return ok(found?.personId ?? null)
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
      attempt(async () =>
        ok(
          await inTurn(db, personId, async (tx) => {
            // A code waiting to be exchanged would give tokens after the others are gone.
            await tx
              .delete(oauthAuthorizations)
              .where(
                and(
                  eq(oauthAuthorizations.personId, personId),
                  eq(oauthAuthorizations.clientId, clientId),
                ),
              )
            const ended = await tx
              .delete(oauthTokens)
              .where(and(eq(oauthTokens.personId, personId), eq(oauthTokens.clientId, clientId)))
              .returning({ hash: oauthTokens.tokenHash })
            return ended.length > 0
          }),
        ),
      ),
  }
}

function accessStore(db: PostgresDatabase): AccessStore {
  return {
    endAll: (personId, { keep, otherWay, at }) =>
      attempt(async () => {
        await inTurn(db, personId, async (tx) => {
          const [kept] =
            keep === null
              ? []
              : await tx
                  .select({ passkeyId: sessions.passkeyId })
                  .from(sessions)
                  .where(and(eq(sessions.tokenHash, keep), eq(sessions.personId, personId)))
          await tx.delete(signInProofs).where(proofsOf(tx, personId))
          await tx
            .update(apiKeys)
            .set({ revokedAt: at })
            .where(and(eq(apiKeys.personId, personId), isNull(apiKeys.revokedAt)))
          await tx.delete(oauthAuthorizations).where(eq(oauthAuthorizations.personId, personId))
          await tx.delete(oauthTokens).where(eq(oauthTokens.personId, personId))
          const mine = kept?.passkeyId ?? ''
          await tx.delete(passkeys).where(
            and(
              eq(passkeys.personId, personId),
              ne(passkeys.id, mine),
              otherWay
                ? undefined
                : or(
                    exists(aPasswordOf(tx, personId)),
                    exists(
                      tx
                        .select({ id: others.id })
                        .from(others)
                        .where(and(eq(others.personId, personId), eq(others.id, mine))),
                    ),
                  ),
            ),
          )
          await tx
            .delete(sessions)
            .where(and(eq(sessions.personId, personId), ne(sessions.tokenHash, keep ?? '')))
        })
        return ok(undefined)
      }),
  }
}

const SIGN_UP = 'sign_up'
const WAY_IN = 'way_in'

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
    ask: ({ personId, email, askedAt }, refusedSince) =>
      attempt(async () => {
        const address = email.toLowerCase()
        const kept = await db
          .insert(accountRequests)
          .values({ personId, email: address, askedAt })
          .onConflictDoUpdate({
            target: accountRequests.personId,
            set: { email: address, askedAt, answer: null, answeredAt: null },
            setWhere: or(
              isNull(accountRequests.answer),
              ne(accountRequests.answer, 'refused'),
              lte(accountRequests.answeredAt, refusedSince),
            )!,
          })
          .returning({ personId: accountRequests.personId })
        return ok(kept.length > 0)
      }),
    requestOf: (personId) =>
      attempt(async () => {
        const [row] = await db
          .select()
          .from(accountRequests)
          .where(eq(accountRequests.personId, personId))
        return ok(row ?? null)
      }),
    requests: () =>
      attempt(async () => {
        const rows = await db
          .select()
          .from(accountRequests)
          .where(isNull(accountRequests.answer))
          .orderBy(asc(accountRequests.askedAt), asc(accountRequests.personId))
        const seen = new Set<string>()
        return ok(rows.filter(({ email }) => !seen.has(email) && seen.add(email)))
      }),
    answer: (email, answer, { personId, at }) =>
      attempt(() =>
        db.transaction(async (tx) => {
          const address = email.toLowerCase()
          const answered = await tx
            .update(accountRequests)
            .set({ answer, answeredAt: at })
            .where(and(eq(accountRequests.email, address), isNull(accountRequests.answer)))
            .returning({ personId: accountRequests.personId })
          if (answered.length > 0 && answer === 'accepted')
            await tx
              .insert(signUpInvitations)
              .values({ email: address, invitedBy: personId, invitedAt: at })
              .onConflictDoNothing()
          return ok(answered.length > 0)
        }),
      ),
    forgetRequest: (personId) =>
      attempt(async () => {
        await db.delete(accountRequests).where(eq(accountRequests.personId, personId))
        return ok(undefined)
      }),
  }
}

function wayInStore(db: PostgresDatabase): WayInStore {
  return {
    since: (way, now) =>
      attempt(async () => {
        const kept = { value: way, changedAt: now }
        await db
          .insert(instanceSettings)
          .values({ name: WAY_IN, ...kept })
          .onConflictDoUpdate({
            target: instanceSettings.name,
            set: kept,
            setWhere: ne(instanceSettings.value, way),
          })
        const [row] = await db
          .select({ since: instanceSettings.changedAt })
          .from(instanceSettings)
          .where(eq(instanceSettings.name, WAY_IN))
        return ok(row?.since ?? now)
      }),
  }
}

const aPasswordOf = (db: Pick<PostgresDatabase, 'select'>, personId: string) =>
  db
    .select({ personId: passwords.personId })
    .from(passwords)
    .where(eq(passwords.personId, personId))
const others = alias(passkeys, 'others')
/** A passkey of the person, other than `except`. */
const aPasskeyOf = (db: Pick<PostgresDatabase, 'select'>, personId: string, except = '') =>
  db
    .select({ id: others.id })
    .from(others)
    .where(and(eq(others.personId, personId), ne(others.id, except)))

const storedPassword = {
  personId: passwords.personId,
  address: passwords.address,
  hash: passwords.hash,
}

function passwordStore(db: PostgresDatabase): PasswordStore {
  return {
    ofAddress: (address) =>
      attempt(async () =>
        ok(
          await db
            .select(storedPassword)
            .from(passwords)
            .where(eq(passwords.address, address.toLowerCase()))
            .orderBy(asc(passwords.changedAt), asc(passwords.personId)),
        ),
      ),
    of: (personId) =>
      attempt(async () => {
        const [row] = await db
          .select(storedPassword)
          .from(passwords)
          .where(eq(passwords.personId, personId))
        return ok(row ?? null)
      }),
    set: ({ personId, address, hash }, at, { from = null, alone = false } = {}) =>
      attempt(async () => {
        const kept = { address: address.toLowerCase(), hash, changedAt: at }
        return ok(
          await inTurn(db, personId, async (tx) => {
            if (!(await holds(tx, personId, from))) return false
            await tx
              .insert(passwords)
              .values({ personId, ...kept })
              .onConflictDoUpdate({ target: passwords.personId, set: kept })
            if (alone) {
              await tx.delete(signInProofs).where(proofsOf(tx, personId))
              await tx.delete(sessions).where(eq(sessions.personId, personId))
            }
            return true
          }),
        )
      }),
    readdress: (personId, address) =>
      attempt(async () => {
        await db
          .update(passwords)
          .set({ address: address.toLowerCase() })
          .where(eq(passwords.personId, personId))
        return ok(undefined)
      }),
    remove: (personId, { otherWay }) =>
      attempt<Removal>(() =>
        inTurn(db, personId, async (tx) => {
          const removed = await tx
            .delete(passwords)
            .where(
              and(
                eq(passwords.personId, personId),
                otherWay ? undefined : exists(aPasskeyOf(tx, personId)),
              ),
            )
            .returning({ personId: passwords.personId })
          if (removed.length > 0) return ok('removed')
          const left = await tx
            .select({ personId: passwords.personId })
            .from(passwords)
            .where(eq(passwords.personId, personId))
          return ok(left.length > 0 ? 'last' : 'absent')
        }),
      ),
  }
}

const passkeyOf = (row: typeof passkeys.$inferSelect): Passkey => ({
  ...row,
  transports: row.transports.split(',').filter((it) => it !== ''),
})

function passkeyStore(db: PostgresDatabase): PasskeyStore {
  return {
    add: (passkey, from) =>
      attempt(async () =>
        ok(
          await inTurn(db, passkey.personId, async (tx) => {
            if (!(await holds(tx, passkey.personId, from))) return false
            const added = await tx
              .insert(passkeys)
              .values({ ...passkey, transports: passkey.transports.join(',') })
              .onConflictDoNothing()
              .returning({ id: passkeys.id })
            return added.length > 0
          }),
        ),
      ),
    find: (id) =>
      attempt(async () => {
        const [row] = await db.select().from(passkeys).where(eq(passkeys.id, id))
        return ok(row ? passkeyOf(row) : null)
      }),
    list: (personId) =>
      attempt(async () => {
        const rows = await db
          .select()
          .from(passkeys)
          .where(eq(passkeys.personId, personId))
          .orderBy(asc(passkeys.createdAt), asc(passkeys.id))
        return ok(rows.map(passkeyOf))
      }),
    anyUnverified: () =>
      attempt(async () => {
        const [row] = await db
          .select({ id: passkeys.id })
          .from(passkeys)
          .where(eq(passkeys.verified, false))
          .limit(1)
        return ok(row !== undefined)
      }),
    used: (id, { counter, verified, at }) =>
      attempt(async () => {
        await db
          .update(passkeys)
          .set({ counter, usedAt: at, ...(verified ? { verified } : {}) })
          .where(eq(passkeys.id, id))
        return ok(undefined)
      }),
    remove: (personId, id, { otherWay }) =>
      attempt<Removal>(() =>
        inTurn(db, personId, async (tx) => {
          const removed = await tx
            .delete(passkeys)
            .where(
              and(
                eq(passkeys.id, id),
                eq(passkeys.personId, personId),
                otherWay
                  ? undefined
                  : or(exists(aPasswordOf(tx, personId)), exists(aPasskeyOf(tx, personId, id))),
              ),
            )
            .returning({ personId: passkeys.personId })
          if (removed.length > 0) return ok('removed')
          const left = await tx
            .select({ personId: passkeys.personId })
            .from(passkeys)
            .where(and(eq(passkeys.id, id), eq(passkeys.personId, personId)))
          return ok(left.length > 0 ? 'last' : 'absent')
        }),
      ),
  }
}

const stillServes = (hash: string, kinds: readonly SignInProof['kind'][], now: Date) =>
  and(
    eq(signInProofs.hash, hash),
    inArray(signInProofs.kind, [...kinds]),
    gt(signInProofs.expiresAt, now),
  )

const proofIn = ([row]: readonly (typeof signInProofs.$inferSelect)[]) =>
  ok(row ? { ...row, kind: row.kind as SignInProof['kind'] } : null)

function signInProofStore(db: PostgresDatabase): SignInProofStore {
  return {
    keep: (proof, from) =>
      attempt(async () => {
        if (!from) {
          await db.insert(signInProofs).values(proof)
          return ok(true)
        }
        return ok(
          await inTurn(db, from.of, async (tx) => {
            if (!(await holds(tx, from.of, from.basis))) return false
            await tx.insert(signInProofs).values(proof)
            return true
          }),
        )
      }),
    read: (hash, kinds, now) =>
      attempt(async () =>
        proofIn(
          await db
            .select()
            .from(signInProofs)
            .where(stillServes(hash, kinds, now)),
        ),
      ),
    take: (hash, kinds, now) =>
      attempt(async () =>
        proofIn(
          await db
            .delete(signInProofs)
            .where(stillServes(hash, kinds, now))
            .returning(),
        ),
      ),
    serves: (kind, email, now) =>
      attempt(async () => {
        const [row] = await db
          .select({ hash: signInProofs.hash })
          .from(signInProofs)
          .where(
            and(
              eq(signInProofs.kind, kind),
              eq(signInProofs.email, email),
              gt(signInProofs.expiresAt, now),
            ),
          )
          .limit(1)
        return ok(row !== undefined)
      }),
    forgetOf: (personId) =>
      attempt(async () => {
        await inTurn(db, personId, (tx) => tx.delete(signInProofs).where(proofsOf(tx, personId)))
        return ok(undefined)
      }),
    forgetEnded: (now) =>
      attempt(async () => {
        await db.delete(signInProofs).where(lte(signInProofs.expiresAt, now))
        return ok(undefined)
      }),
  }
}

function signInTryStore(db: PostgresDatabase): SignInTryStore {
  /** When one more turn may be taken; `null` for now. */
  const next = async (key: string, { atOnce, everyMs }: Rate, now: Date) => {
    const [row] = await db
      .select({ at: signInTries.at })
      .from(signInTries)
      .where(eq(signInTries.key, key))
    const free = (row?.at.getTime() ?? 0) - (atOnce - 1) * everyMs
    return free > now.getTime() ? new Date(free) : null
  }
  return {
    // What is counted is kept as the moment when nothing of it is left. One statement reads and writes
    // it, so that many at once are each counted.
    take: (key, { atOnce, everyMs }, now) =>
      attempt(async () => {
        const later = sql`greatest(${signInTries.at}, ${now.toISOString()}::timestamptz) + ${everyMs} * interval '1 millisecond'`
        const taken = await db
          .insert(signInTries)
          .values({ key, at: new Date(now.getTime() + everyMs) })
          .onConflictDoUpdate({
            target: signInTries.key,
            set: { at: later },
            setWhere: sql`${later} <= ${new Date(now.getTime() + atOnce * everyMs).toISOString()}::timestamptz`,
          })
          .returning({ key: signInTries.key })
        if (taken.length > 0) return ok(null)
        return ok((await next(key, { atOnce, everyMs }, now)) ?? now)
      }),
    next: (key, rate, now) => attempt(async () => ok(await next(key, rate, now))),
    giveBack: (key, { everyMs }) =>
      attempt(async () => {
        await db
          .update(signInTries)
          .set({ at: sql`${signInTries.at} - ${everyMs} * interval '1 millisecond'` })
          .where(eq(signInTries.key, key))
        return ok(undefined)
      }),
    forgetBefore: (now) =>
      attempt(async () => {
        await db.delete(signInTries).where(lte(signInTries.at, now))
        return ok(undefined)
      }),
  }
}

function scimUserStore(db: PostgresDatabase): ScimUserStore {
  return {
    put: ({ personId, userName, externalId }) =>
      attempt(async () => {
        const other = db
          .select({ personId: scimUsers.personId })
          .from(scimUsers)
          .where(and(eq(scimUsers.userName, userName), ne(scimUsers.personId, personId)))
        if ((await other).length > 0) return ok(false)
        try {
          await db
            .insert(scimUsers)
            .values({ personId, userName, externalId })
            .onConflictDoUpdate({ target: scimUsers.personId, set: { userName, externalId } })
        } catch (cause) {
          // Another request gave the name in between.
          if ((await other).length > 0) return ok(false)
          throw cause
        }
        return ok(true)
      }),
    get: (personId) =>
      attempt(async () => {
        const [row] = await db.select().from(scimUsers).where(eq(scimUsers.personId, personId))
        return ok(row ?? null)
      }),
    byExternalId: (externalId) =>
      attempt(async () => {
        const [row] = await db.select().from(scimUsers).where(eq(scimUsers.externalId, externalId))
        return ok(row ?? null)
      }),
    list: (userName) =>
      attempt(async () =>
        ok(
          await db
            .select()
            .from(scimUsers)
            .where(userName === undefined ? undefined : eq(scimUsers.userName, userName))
            .orderBy(asc(scimUsers.userName)),
        ),
      ),
  }
}

/** Every store of the authentication module on Postgres. */
export function postgresAuthStores(db: PostgresDatabase): AuthStores {
  return {
    access: accessStore(db),
    people: peopleStore(db),
    sessions: sessionStore(db),
    apiKeys: apiKeyStore(db),
    earlierPrograms: earlierProgramStore(db),
    guests: guestStore(db),
    oauth: oauthStore(db),
    signUp: signUpStore(db),
    passwords: passwordStore(db),
    passkeys: passkeyStore(db),
    proofs: signInProofStore(db),
    tries: signInTryStore(db),
    scimUsers: scimUserStore(db),
    wayIn: wayInStore(db),
  }
}
