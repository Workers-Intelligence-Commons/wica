// ADR 0085: someone with an account from before usernames gets one from their name, and keeps
// everything else; two people of one name each get their own; a guest has none.

import { expect, setDefaultTimeout, test } from 'bun:test'
import { postgresAuthStores } from '../../src/auth/adapters/postgres/store.ts'
import { sqliteAuthStores } from '../../src/auth/adapters/sqlite/store.ts'
import { type AuthStores, GUEST_PROVIDER } from '../../src/auth/port.ts'
import { contactStore } from '../../src/contacts/adapters/store.ts'
import { usernames } from '../../src/contacts/people.ts'
import type { ContactStore } from '../../src/contacts/port.ts'
import type { Result } from '../../src/result.ts'
import { databases } from '../storage.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

const at = new Date(Date.UTC(2026, 0, 1))

const value = async <T>(it: Promise<Result<T, { readonly _tag: string }>>): Promise<T> => {
  const found = await it
  if (!found.ok) throw new Error(JSON.stringify(found.failure))
  return found.value
}

type Opened = {
  readonly auth: Pick<AuthStores, 'people'>
  readonly contacts: ContactStore
  readonly close: () => Promise<void>
}
const opened: Readonly<Record<string, () => Promise<Opened>>> = {
  async Postgres() {
    const { db, close } = await databases.postgres()
    return { auth: postgresAuthStores(db), contacts: contactStore(db), close }
  },
  async SQLite() {
    const { db, close } = await databases.sqlite()
    return { auth: sqliteAuthStores(db), contacts: contactStore(db), close }
  },
  async D1() {
    const { db, close } = await databases.d1()
    return { auth: sqliteAuthStores(db), contacts: contactStore(db), close }
  },
}

for (const [name, open] of Object.entries(opened))
  test(`people from before usernames each get their own on ${name}`, async () => {
    const { auth, contacts, close } = await open()
    const { people } = auth
    const from = [
      ['1', 'Sam Petit'],
      ['2', 'Sam Petit'],
      ['3', 'Zoé'],
      ['4', '李雷'],
      ['5', 'Admin'],
    ] as const
    for (const [i, [id, called]] of from.entries())
      await value(people.create({ id, name: called, at: new Date(at.getTime() + i * 1000) }))
    await value(
      people.createWithIdentity(
        { id: 'guest', name: 'Guest', at },
        { provider: GUEST_PROVIDER, subject: 'key' },
      ),
    )
    const before = await value(people.list())

    const names = usernames({ store: contacts, people, now: () => at })
    // Someone is found by the name they will get before they ever come back.
    expect(await value(names.whose('sam'))).toBe('1')
    const given = await value(names.of([...from.map(([id]) => id), 'guest']))
    expect(given.get('1')).toBe('sam')
    // The second of the same name gets the whole of it.
    expect(given.get('2')).toBe('sam-petit')
    expect(given.get('3')).toBe('zoe')
    expect([...given.keys()].toSorted()).toEqual(['1', '2', '3', '4', '5'])
    expect(new Set(given.values()).size).toBe(from.length)
    // A name that would pass for the ones who run this Wica is nobody's.
    expect(given.get('5')).not.toBe('admin')
    for (const [id, username] of given) expect(await value(names.whose(username))).toBe(id)
    // Asked again, on a server that has just started, each still has the same.
    const again = usernames({ store: contacts, people, now: () => at })
    expect(await value(again.of(from.map(([id]) => id)))).toEqual(new Map(given))
    expect(await value(people.list())).toEqual(before)
    await close()
  })
