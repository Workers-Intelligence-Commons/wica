import { describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { withCast } from '../known-rows.ts'
import {
  type ConformanceDatabases,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../storage.ts'
import { saidStore } from './adapters/store.ts'
import type { Reading, SaidMessage, SaidStore } from './port.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`failed: ${JSON.stringify(result.failure)}`)
  return result.value
}
/** A message written `at` minutes after the first one. */
const said = (item: string, text: string, at = 0): SaidMessage => ({
  item,
  at: new Date(Date.UTC(2026, 0, 1, 0, at)).toISOString(),
  by: 'person',
  sender: null,
  text,
})
const reading = (journal: string, upTo: number, messages: readonly SaidMessage[]): Reading => ({
  room: journal.split('~')[0]!,
  journal,
  upTo,
  said: messages,
  gone: [],
})

type Opened = { readonly said: SaidStore; readonly close: () => Promise<void> }

const on =
  (open: () => Promise<{ db: PostgresDatabase | SqliteDatabase; close: () => Promise<void> }>) =>
  async () => {
    const { db, close } = await open()
    const forget = (room: string) =>
      rowsFrom(db, sql`delete from rooms where id = ${room} returning id`)
    return { said: saidStore(db), close, forget }
  }

const texts = async (store: SaidStore, journals: string[], words: string[], limit = 10) =>
  value(await store.find(journals, words, limit)).map(({ text }) => text)

/** Runs the behavior `SaidStore` promises against every database it is on (ADR 0099). */
export function saidStoreConformance(
  bare: ConformanceDatabases,
  remote: Readonly<Record<string, () => Promise<Opened>>> = {},
): void {
  const databases = withCast(bare)
  const adapters: Record<
    string,
    () => Promise<Opened & { readonly forget?: (room: string) => Promise<unknown> }>
  > = {
    postgres: on(databases.postgres),
    sqlite: on(databases.sqlite),
    d1: on(databases.d1),
    ...remote,
  }
  for (const [name, open] of Object.entries(adapters))
    describe(`SaidStore on ${name}`, () => {
      test('finds the messages that hold every word, whatever their case and accents', async () => {
        const { said: store, close } = await open()
        const all = [
          said('i1', 'The BOILER is noisy'),
          said('i2', 'Réparer la chaudière à Noël', 1),
          said('i3', '100% of_it', 2),
          said('i4', 'Ça va, 日本語 и привет', 3),
        ]
        value(await store.keep(reading('garden', 4, all)))
        expect(await texts(store, ['garden'], ['boiler'])).toEqual(['The BOILER is noisy'])
        expect(await texts(store, ['garden'], ['NOEL', 'reparer'])).toEqual([all[1]!.text])
        expect(await texts(store, ['garden'], ['noel', 'boiler'])).toEqual([])
        // What a database takes for a pattern is a character like the others.
        expect(await texts(store, ['garden'], ['%'])).toEqual(['100% of_it'])
        expect(await texts(store, ['garden'], ['f_i'])).toEqual(['100% of_it'])
        expect(await texts(store, ['garden'], ["'; drop table rooms; --"])).toEqual([])
        expect(await texts(store, ['garden'], ['日本'])).toEqual([all[3]!.text])
        expect(await texts(store, ['garden'], ['ПРИВЕТ'])).toEqual([all[3]!.text])
        // Longer than a pattern of D1 may be.
        expect(await texts(store, ['garden'], ['x'.repeat(200)])).toEqual([])
        expect(await texts(store, ['garden'], [])).toEqual([])
        await close()
      })

      test('looks only in the journals it is given, the newest first, up to the limit', async () => {
        const { said: store, close } = await open()
        value(await store.keep(reading('garden', 1, [said('i1', 'tea one', 1)])))
        value(await store.keep(reading('garden~1', 1, [said('i1', 'tea two', 5)])))
        value(await store.keep(reading('papers', 1, [said('i1', 'tea three', 3)])))
        expect(await texts(store, ['garden', 'garden~1', 'papers'], ['tea'])).toEqual([
          'tea two',
          'tea three',
          'tea one',
        ])
        expect(await texts(store, ['garden', 'garden~1', 'papers'], ['tea'], 2)).toEqual([
          'tea two',
          'tea three',
        ])
        expect(await texts(store, ['papers'], ['tea'])).toEqual(['tea three'])
        expect(await texts(store, [], ['tea'])).toEqual([])
        const [found] = value(await store.find(['garden~1'], ['two'], 1))
        expect(found).toEqual({ ...said('i1', 'tea two', 5), room: 'garden', journal: 'garden~1' })
        await close()
      })

      test('looks in more journals, and keeps longer readings, than one statement names', async () => {
        const { said: store, close } = await open()
        const many = Array.from({ length: 60 }, (_, i) => said(`i${i}`, `tea ${i}`, i))
        value(await store.keep(reading('garden~200', 60, many)))
        const journals = Array.from({ length: 250 }, (_, i) => `garden~${i}`)
        const words = Array.from({ length: 30 }, () => 'tea')
        expect(await texts(store, journals, words, 3)).toEqual(['tea 59', 'tea 58', 'tea 57'])
        expect(value(await store.readTo(journals))).toEqual(new Map([['garden~200', 60]]))
        await close()
      })

      test('keeps what changed, and nothing of what is gone', async () => {
        const { said: store, close } = await open()
        value(await store.keep(reading('garden', 2, [said('i1', 'tea'), said('i2', 'milk')])))
        value(
          await store.keep({ ...reading('garden', 4, [said('i1', 'coffee')]), gone: ['i2', 'i9'] }),
        )
        expect(await texts(store, ['garden'], ['tea'])).toEqual([])
        expect(await texts(store, ['garden'], ['milk'])).toEqual([])
        expect(await texts(store, ['garden'], ['coffee'])).toEqual(['coffee'])
        value(await store.keep({ ...reading('garden', 9, [said('i7', 'water')]), gone: 'all' }))
        expect(await texts(store, ['garden'], ['coffee'])).toEqual([])
        expect(await texts(store, ['garden'], ['water'])).toEqual(['water'])
        expect(value(await store.readTo(['garden', 'papers']))).toEqual(new Map([['garden', 9]]))
        await close()
      })

      test('keeps nothing of a room that is gone', async () => {
        const { said: store, close, forget } = await open()
        value(await store.keep(reading('nowhere', 1, [said('i1', 'tea')])))
        expect(await texts(store, ['nowhere'], ['tea'])).toEqual([])
        if (forget) {
          value(await store.keep(reading('garden', 1, [said('i1', 'tea')])))
          await forget('garden')
          expect(await texts(store, ['garden'], ['tea'])).toEqual([])
          expect(value(await store.readTo(['garden']))).toEqual(new Map())
        }
        await close()
      })

      test('says that its storage does not answer', async () => {
        const { said: store, close } = await open()
        await close()
        for (const result of [
          await store.readTo(['garden']),
          await store.keep(reading('garden', 1, [said('i1', 'tea')])),
          await store.find(['garden'], ['tea'], 1),
        ])
          expect(result).toMatchObject({ ok: false, failure: { _tag: 'StorageUnavailable' } })
      })
    })
}
