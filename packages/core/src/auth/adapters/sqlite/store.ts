import { isLanguage } from '@workers-intelligence-commons/wica-client/api'
import {
  and,
  asc,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias, type SQLiteTable } from 'drizzle-orm/sqlite-core'
import { fail, ok, type Result } from '../../../result.ts'
import type { SqliteDatabase, SqliteSyncDatabase } from '../../../storage.ts'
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
  Basis,
  EarlierProgramStore,
  EmailTaken,
  AuthStores,
  GuestStore,
  Identity,
  IdentityTaken,
  NewPerson,
  OAuthGrant,
  OAuthStore,
  OAuthTokens,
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

// The same promises as the Postgres adapter, written against the SQLite builders (ADR 0009). D1 has
// no transaction in which code decides between two statements, only statements that run together, so
// what makes an access asks in its own statement whether it still may.

async function attempt<A, E extends { readonly _tag: string } = never>(
  run: () => Promise<Result<A, E>>,
): Promise<Result<A, E | StorageFailure>> {
  try {
    return await run()
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

/** A statement that says which rows it wrote. */
type Statement = { all(): unknown }

/**
 * Runs the statements together: nothing else writes between two of them, and none is kept when one
 * fails. Gives the rows each one wrote.
 */
async function together(
  db: SqliteDatabase,
  build: (db: SqliteDatabase) => readonly Statement[],
): Promise<readonly (readonly unknown[])[]> {
  if ('batch' in db)
    return (db as { batch(all: readonly Statement[]): Promise<unknown[][]> }).batch(build(db))
  return (db as SqliteSyncDatabase).transaction((tx) =>
    build(tx).map((statement) => statement.all() as unknown[]),
  )
}

/** Whether the person has access and `from` still holds, asked by the statement it is part of. */
function holds(db: SqliteDatabase, personId: string, from: Basis | null = null): SQL | undefined {
  const person = exists(
    db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.id, personId), isNull(people.deactivatedAt))),
  )
  return and(person, from === null ? undefined : exists(basisOf(db, personId, from)))
}

const asking = alias(sessions, 'asking')
function basisOf(db: SqliteDatabase, personId: string, from: Basis) {
  switch (from.kind) {
    case 'session':
      return db
        .select({ is: sql`1` })
        .from(asking)
        .where(and(eq(asking.tokenHash, from.tokenHash), eq(asking.personId, personId)))
    case 'passkey':
      return db
        .select({ is: sql`1` })
        .from(passkeys)
        .where(and(eq(passkeys.id, from.id), eq(passkeys.personId, personId)))
    case 'password':
      return db
        .select({ is: sql`1` })
        .from(passwords)
        .where(and(eq(passwords.personId, personId), eq(passwords.hash, from.hash)))
    case 'link':
      return db
        .select({ is: sql`1` })
        .from(signInProofs)
        .where(stillServes(from.hash, ['enter'], from.now))
  }
}

/** Inserts the row if `condition` is true when the statement runs. */
function insertIf<T extends SQLiteTable>(
  db: SqliteDatabase,
  table: T,
  row: T['$inferInsert'],
  condition: SQL | undefined,
) {
  const given = row as Readonly<Record<string, unknown>>
  const values = Object.fromEntries(
    Object.entries(getTableColumns(table)).map(([name, column]) => [
      name,
      sql`${sql.param(given[name] ?? column.default ?? null, column)}`.as(name),
    ]),
  )
  const from = db
    .select(values)
    .from(sql`(select 1)`)
    .where(condition)
  return db.insert(table).select(from as never)
}

const proofsOf = (db: SqliteDatabase, personId: string) =>
  or(
    eq(signInProofs.personId, personId),
    inArray(
      signInProofs.email,
      db.select({ email: people.email }).from(people).where(eq(people.id, personId)),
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
const guestIds = (db: SqliteDatabase) =>
  db
    .select({ id: identities.personId })
    .from(identities)
    .groupBy(identities.personId)
    .having(sql`count(*) = 1 and min(${identities.provider}) = ${GUEST_PROVIDER}`)

function peopleStore(db: SqliteDatabase): PeopleStore {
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
        const [linked = []] = await together(db, (tx) => [
          insertIf(
            tx,
            identities,
            { ...identity, personId, linkedAt: link.now },
            exists(
              tx
                .select({ id: signInProofs.hash })
                .from(signInProofs)
                .where(
                  and(
                    stillServes(link.hash, ['tie'], link.now),
                    eq(signInProofs.personId, personId),
                  ),
                ),
            ),
          )
            .onConflictDoNothing()
            .returning({ id: identities.personId }),
          tx
            .delete(signInProofs)
            .where(
              and(
                eq(signInProofs.kind, 'tie'),
                eq(signInProofs.personId, personId),
                exists(
                  tx
                    .select({ id: identities.personId })
                    .from(identities)
                    .where(and(identityIs(identity), eq(identities.personId, personId))),
                ),
              ),
            )
            .returning({ id: signInProofs.hash }),
        ])
        if (linked.length > 0) return ok(true)
        const [serves] = await db
          .select({ id: signInProofs.hash })
          .from(signInProofs)
          .where(
            and(stillServes(link.hash, ['tie'], link.now), eq(signInProofs.personId, personId)),
          )
        return serves === undefined
          ? ok(false)
          : fail({ _tag: 'IdentityTaken', personId: (await owner(identity)) ?? '' })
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
          const set = await db
            .update(people)
            .set({ email: address })
            .where(
              and(eq(people.id, personId), from ? exists(basisOf(db, personId, from)) : undefined),
            )
            .returning({ id: people.id })
          return ok(set.length > 0 || !from)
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
        await together(db, (tx) => [
          tx
            .delete(oauthTokens)
            .where(eq(oauthTokens.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(oauthAuthorizations)
            .where(eq(oauthAuthorizations.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(apiKeys)
            .where(eq(apiKeys.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(earlierPrograms)
            .where(eq(earlierPrograms.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(sessions)
            .where(eq(sessions.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(signInProofs)
            .where(eq(signInProofs.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(passkeys)
            .where(eq(passkeys.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(passwords)
            .where(eq(passwords.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(scimUsers)
            .where(eq(scimUsers.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(guests)
            .where(eq(guests.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(identities)
            .where(eq(identities.personId, personId))
            .returning({ is: sql`1` }),
          tx
            .delete(people)
            .where(eq(people.id, personId))
            .returning({ is: sql`1` }),
        ])
        return ok(undefined)
      }),
  }
}

function sessionStore(db: SqliteDatabase): SessionStore {
  return {
    open: (session, from) =>
      attempt(async () => {
        const [opened = []] = await together(db, (tx) => [
          insertIf(tx, sessions, session, holds(tx, session.personId, from)).returning({
            id: sessions.tokenHash,
          }),
          ...(from?.kind === 'link'
            ? [
                tx
                  .delete(signInProofs)
                  .where(eq(signInProofs.hash, from.hash))
                  .returning({ id: signInProofs.hash }),
              ]
            : []),
        ])
        return ok(opened.length > 0)
      }),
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
        await db.delete(sessions).where(eq(sessions.personId, personId))
        return ok(undefined)
      }),
  }
}

/** The key `id` of the person, not revoked. */
const liveKey = (personId: string, id: string) =>
  and(eq(apiKeys.id, id), eq(apiKeys.personId, personId), isNull(apiKeys.revokedAt))

function apiKeyStore(db: SqliteDatabase): ApiKeyStore {
  return {
    create: (key, from) =>
      attempt(async () => {
        const created = await insertIf(
          db,
          apiKeys,
          { ...key, rights: key.rights.join(' ') },
          holds(db, key.personId, from),
        ).returning({ id: apiKeys.id })
        return ok(created.length > 0)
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

function earlierProgramStore(db: SqliteDatabase): EarlierProgramStore {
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

function guestStore(db: SqliteDatabase): GuestStore {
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

/** The two tokens, written while `condition` is true. */
const give = (
  on: SqliteDatabase,
  family: string,
  { clientId, personId, rights: given }: OAuthGrant,
  { accessHash, accessExpiresAt, refreshHash, refreshExpiresAt }: OAuthTokens,
  condition: SQL | undefined,
) => {
  const common = { family, clientId, personId, rights: given.join(' ') }
  return [
    { ...common, tokenHash: accessHash, kind: 'access' as const, expiresAt: accessExpiresAt },
    { ...common, tokenHash: refreshHash, kind: 'refresh' as const, expiresAt: refreshExpiresAt },
  ].map((row) =>
    insertIf(on, oauthTokens, row, condition).returning({ hash: oauthTokens.tokenHash }),
  )
}

function oauthStore(db: SqliteDatabase): OAuthStore {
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
      attempt(async () => {
        const updated = await db
          .update(oauthAuthorizations)
          .set({ personId, codeHash })
          .where(
            and(
              eq(oauthAuthorizations.id, id),
              isNull(oauthAuthorizations.codeHash),
              gt(oauthAuthorizations.expiresAt, now),
              holds(db, personId, from),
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
    approved: (codeHash, now) => attempt(async () => ok(await approved(codeHash, now))),
    exchange: (codeHash, family, tokens, now) =>
      attempt(async () => {
        const found = await approved(codeHash, now)
        if (found === null) return ok(null)
        const { clientId, personId, rights: given } = found
        const grant = { clientId, personId, rights: given }
        const [gave = []] = await together(db, (tx) => [
          ...give(
            tx,
            family,
            grant,
            tokens,
            and(
              holds(tx, personId),
              exists(
                tx
                  .select({ id: oauthAuthorizations.id })
                  .from(oauthAuthorizations)
                  .where(eq(oauthAuthorizations.codeHash, codeHash)),
              ),
            ),
          ),
          tx
            .delete(oauthAuthorizations)
            .where(eq(oauthAuthorizations.codeHash, codeHash))
            .returning({ id: oauthAuthorizations.id }),
        ])
        return ok(gave.length > 0 ? grant : null)
      }),
    issue: ({ family, grant, ...tokens }) =>
      attempt(async () => {
        await together(db, (tx) => give(tx, family, grant, tokens, undefined))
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
          .select({
            family: oauthTokens.family,
            personId: oauthTokens.personId,
            rights: oauthTokens.rights,
          })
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
        const grant = { clientId, personId, rights: rights(known.rights) }
        const former = alias(oauthTokens, 'former')
        const [gave = []] = await together(db, (tx) => {
          const unused = and(
            holds(tx, personId),
            exists(
              tx
                .select({ hash: former.tokenHash })
                .from(former)
                .where(
                  and(eq(former.tokenHash, hash), isNull(former.usedAt), gt(former.expiresAt, now)),
                ),
            ),
          )
          return [
            ...give(tx, family, grant, tokens, unused),
            // The family's earlier access tokens end with the rotation.
            tx
              .delete(oauthTokens)
              .where(
                and(
                  eq(oauthTokens.family, family),
                  eq(oauthTokens.kind, 'access'),
                  ne(oauthTokens.tokenHash, tokens.accessHash),
                  unused,
                ),
              )
              .returning({ hash: oauthTokens.tokenHash }),
            tx
              .update(oauthTokens)
              .set({ usedAt: now })
              .where(and(eq(oauthTokens.tokenHash, hash), unused))
              .returning({ hash: oauthTokens.tokenHash }),
          ]
        })
        if (gave.length > 0) return ok({ kind: 'rotated', grant })
        const again = await db
          .select({ family: oauthTokens.family })
          .from(oauthTokens)
          .where(and(eq(oauthTokens.tokenHash, hash), isNotNull(oauthTokens.usedAt)))
        if (again.length === 0) return ok({ kind: 'unknown' })
        await db.delete(oauthTokens).where(eq(oauthTokens.family, family))
        return ok({ kind: 'reused' })
      }),
    revoke: (hash) =>
      attempt(async () => {
        const family = db
          .select({ family: oauthTokens.family })
          .from(oauthTokens)
          .where(eq(oauthTokens.tokenHash, hash))
        const [ended] = await db
          .delete(oauthTokens)
          .where(inArray(oauthTokens.family, family))
          .returning({ personId: oauthTokens.personId })
        return ok(ended?.personId ?? null)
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
        const [, ended = []] = await together(db, (tx) => [
          // A code waiting to be exchanged would give tokens after the others are gone.
          tx
            .delete(oauthAuthorizations)
            .where(
              and(
                eq(oauthAuthorizations.personId, personId),
                eq(oauthAuthorizations.clientId, clientId),
              ),
            )
            .returning({ id: oauthAuthorizations.id }),
          tx
            .delete(oauthTokens)
            .where(and(eq(oauthTokens.personId, personId), eq(oauthTokens.clientId, clientId)))
            .returning({ hash: oauthTokens.tokenHash }),
        ])
        return ok(ended.length > 0)
      }),
  }
}

function accessStore(db: SqliteDatabase): AccessStore {
  return {
    endAll: (personId, { keep, otherWay, at }) =>
      attempt(async () => {
        await together(db, (tx) => {
          const mine = tx
            .select({ id: asking.passkeyId })
            .from(asking)
            .where(
              and(
                eq(asking.tokenHash, keep ?? ''),
                eq(asking.personId, personId),
                isNotNull(asking.passkeyId),
              ),
            )
          return [
            tx
              .delete(signInProofs)
              .where(proofsOf(tx, personId))
              .returning({ hash: signInProofs.hash }),
            tx
              .update(apiKeys)
              .set({ revokedAt: at })
              .where(and(eq(apiKeys.personId, personId), isNull(apiKeys.revokedAt)))
              .returning({ id: apiKeys.id }),
            tx
              .delete(oauthAuthorizations)
              .where(eq(oauthAuthorizations.personId, personId))
              .returning({ id: oauthAuthorizations.id }),
            tx
              .delete(oauthTokens)
              .where(eq(oauthTokens.personId, personId))
              .returning({ hash: oauthTokens.tokenHash }),
            tx
              .delete(passkeys)
              .where(
                and(
                  eq(passkeys.personId, personId),
                  notInArray(passkeys.id, mine),
                  otherWay
                    ? undefined
                    : or(
                        exists(aPasswordOf(tx, personId)),
                        exists(
                          tx
                            .select({ id: others.id })
                            .from(others)
                            .where(and(eq(others.personId, personId), inArray(others.id, mine))),
                        ),
                      ),
                ),
              )
              .returning({ id: passkeys.id }),
            tx
              .delete(sessions)
              .where(and(eq(sessions.personId, personId), ne(sessions.tokenHash, keep ?? '')))
              .returning({ hash: sessions.tokenHash }),
          ]
        })
        return ok(undefined)
      }),
  }
}

const SIGN_UP = 'sign_up'
const WAY_IN = 'way_in'

function signUpStore(db: SqliteDatabase): SignUpStore {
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
      attempt(async () => {
        const address = email.toLowerCase()
        const waits = and(eq(accountRequests.email, address), isNull(accountRequests.answer))
        const answered = await together(db, (tx) => [
          ...(answer === 'accepted'
            ? [
                insertIf(
                  tx,
                  signUpInvitations,
                  { email: address, invitedBy: personId, invitedAt: at },
                  exists(
                    tx
                      .select({ is: sql`1` })
                      .from(accountRequests)
                      .where(waits),
                  ),
                )
                  .onConflictDoNothing()
                  .returning({ email: signUpInvitations.email }),
              ]
            : []),
          tx
            .update(accountRequests)
            .set({ answer, answeredAt: at })
            .where(waits)
            .returning({ personId: accountRequests.personId }),
        ])
        return ok((answered.at(-1) ?? []).length > 0)
      }),
    forgetRequest: (personId) =>
      attempt(async () => {
        await db.delete(accountRequests).where(eq(accountRequests.personId, personId))
        return ok(undefined)
      }),
  }
}

function wayInStore(db: SqliteDatabase): WayInStore {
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

// One statement removes a way in and looks for another: SQLite runs it alone, so two at once cannot
// both go.
const aPasswordOf = (db: SqliteDatabase, personId: string) =>
  db
    .select({ personId: passwords.personId })
    .from(passwords)
    .where(eq(passwords.personId, personId))
const others = alias(passkeys, 'others')
/** A passkey of the person, other than `except`. */
const aPasskeyOf = (db: SqliteDatabase, personId: string, except = '') =>
  db
    .select({ id: others.id })
    .from(others)
    .where(and(eq(others.personId, personId), ne(others.id, except)))

const storedPassword = {
  personId: passwords.personId,
  address: passwords.address,
  hash: passwords.hash,
}

function passwordStore(db: SqliteDatabase): PasswordStore {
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
        const written = await together(db, (tx) => {
          const still = holds(tx, personId, from)
          const set = insertIf(tx, passwords, { personId, ...kept }, still)
            .onConflictDoUpdate({ target: passwords.personId, set: kept })
            .returning({ personId: passwords.personId })
          if (!alone) return [set]
          return [
            set,
            tx
              .delete(signInProofs)
              .where(and(proofsOf(tx, personId), still))
              .returning({ hash: signInProofs.hash }),
            // The session that asks is among them, so nothing after this could ask again.
            tx
              .delete(sessions)
              .where(and(eq(sessions.personId, personId), still))
              .returning({ hash: sessions.tokenHash }),
          ]
        })
        return ok((written[0] ?? []).length > 0)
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
      attempt<Removal>(async () => {
        const removed = await db
          .delete(passwords)
          .where(
            and(
              eq(passwords.personId, personId),
              otherWay ? undefined : exists(aPasskeyOf(db, personId)),
            ),
          )
          .returning({ personId: passwords.personId })
        if (removed.length > 0) return ok('removed')
        const left = await db
          .select({ personId: passwords.personId })
          .from(passwords)
          .where(eq(passwords.personId, personId))
        return ok(left.length > 0 ? 'last' : 'absent')
      }),
  }
}

const passkeyOf = (row: typeof passkeys.$inferSelect): Passkey => ({
  ...row,
  transports: row.transports.split(',').filter((it) => it !== ''),
})

function passkeyStore(db: SqliteDatabase): PasskeyStore {
  return {
    add: (passkey, from) =>
      attempt(async () => {
        const added = await insertIf(
          db,
          passkeys,
          { ...passkey, transports: passkey.transports.join(',') },
          holds(db, passkey.personId, from),
        )
          .onConflictDoNothing()
          .returning({ id: passkeys.id })
        return ok(added.length > 0)
      }),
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
      attempt<Removal>(async () => {
        const removed = await db
          .delete(passkeys)
          .where(
            and(
              eq(passkeys.id, id),
              eq(passkeys.personId, personId),
              otherWay
                ? undefined
                : or(exists(aPasswordOf(db, personId)), exists(aPasskeyOf(db, personId, id))),
            ),
          )
          .returning({ personId: passkeys.personId })
        if (removed.length > 0) return ok('removed')
        const left = await db
          .select({ personId: passkeys.personId })
          .from(passkeys)
          .where(and(eq(passkeys.id, id), eq(passkeys.personId, personId)))
        return ok(left.length > 0 ? 'last' : 'absent')
      }),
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

function signInProofStore(db: SqliteDatabase): SignInProofStore {
  return {
    keep: (proof, from) =>
      attempt(async () => {
        const kept = await insertIf(
          db,
          signInProofs,
          proof,
          from ? holds(db, from.of, from.basis) : undefined,
        ).returning({ hash: signInProofs.hash })
        return ok(kept.length > 0)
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
        await db.delete(signInProofs).where(proofsOf(db, personId))
        return ok(undefined)
      }),
    forgetEnded: (now) =>
      attempt(async () => {
        await db.delete(signInProofs).where(lte(signInProofs.expiresAt, now))
        return ok(undefined)
      }),
  }
}

function signInTryStore(db: SqliteDatabase): SignInTryStore {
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
        const later = sql`max(${signInTries.at}, ${now.getTime()}) + ${everyMs}`
        const taken = await db
          .insert(signInTries)
          .values({ key, at: new Date(now.getTime() + everyMs) })
          .onConflictDoUpdate({
            target: signInTries.key,
            set: { at: later },
            setWhere: sql`${later} <= ${now.getTime() + atOnce * everyMs}`,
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
          .set({ at: sql`${signInTries.at} - ${everyMs}` })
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

function scimUserStore(db: SqliteDatabase): ScimUserStore {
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

/** Every store of the authentication module on SQLite. */
export function sqliteAuthStores(db: SqliteDatabase): AuthStores {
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
