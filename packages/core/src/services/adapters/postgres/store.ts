import { and, asc, eq, inArray } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { CallKey, CallStore, StorageUnavailable } from '../../port.ts'
import { callRow, type CallRow, inParts, patchColumns, toCall } from '../rows.ts'
import { serviceCalls } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

const named = ({ caller, callId }: CallKey) =>
  and(eq(serviceCalls.caller, caller), eq(serviceCalls.callId, callId))

export function postgresCallStore(db: PostgresDatabase): CallStore {
  const rowOf = async (key: CallKey) =>
    (await db.select().from(serviceCalls).where(named(key)))[0] as CallRow | undefined

  return {
    async open(record) {
      try {
        const [kept] = await db
          .insert(serviceCalls)
          .values(callRow(record))
          .onConflictDoNothing()
          .returning()
        const row = (kept as CallRow | undefined) ?? (await rowOf(record))
        return row ? ok(toCall(row)) : unavailable(new Error('the call was erased meanwhile'))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async get(key) {
      try {
        const row = await rowOf(key)
        return ok(row ? toCall(row) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async move(key, from, patch, at) {
      try {
        const [row] = await db
          .update(serviceCalls)
          .set(patchColumns(patch, at))
          .where(and(named(key), inArray(serviceCalls.status, [...from])))
          .returning()
        return ok(row ? toCall(row as CallRow) : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async waiting(person) {
      try {
        const rows = await db
          .select()
          .from(serviceCalls)
          .where(and(eq(serviceCalls.person, person), eq(serviceCalls.status, 'waiting')))
          .orderBy(asc(serviceCalls.createdAt), asc(serviceCalls.caller), asc(serviceCalls.callId))
        return ok(rows.map((row) => toCall(row as CallRow)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async pending(caller) {
      try {
        const rows = await db
          .select()
          .from(serviceCalls)
          .where(
            and(
              eq(serviceCalls.caller, caller),
              inArray(serviceCalls.status, ['waiting', 'allowed']),
            ),
          )
          .orderBy(asc(serviceCalls.createdAt), asc(serviceCalls.callId))
        return ok(rows.map((row) => toCall(row as CallRow)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forgetPerson(person) {
      try {
        await db.delete(serviceCalls).where(eq(serviceCalls.person, person))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forgetCaller(caller) {
      try {
        await db.delete(serviceCalls).where(eq(serviceCalls.caller, caller))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async withdraw(caller) {
      try {
        await db
          .delete(serviceCalls)
          .where(and(eq(serviceCalls.caller, caller), eq(serviceCalls.status, 'waiting')))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forgetCalls(caller, callIds) {
      try {
        for (const some of inParts(callIds))
          await db
            .delete(serviceCalls)
            .where(and(eq(serviceCalls.caller, caller), inArray(serviceCalls.callId, some)))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
