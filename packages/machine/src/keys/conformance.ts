import { describe, expect, test } from 'bun:test'
import type { KeyStore } from './port.ts'

/** A fresh, empty store, and a store whose backing is gone, for each adapter. */
export type KeyStoreFixture = {
  readonly open: () => Promise<KeyStore>
  readonly broken: () => Promise<KeyStore>
}

/** Runs the behavior `KeyStore` promises against every adapter given. */
export function keyStoreConformance(adapters: Record<string, KeyStoreFixture>): void {
  for (const [name, fixture] of Object.entries(adapters)) {
    describe(`KeyStore on ${name}`, () => {
      const key = new Uint8Array([0, 1, 2, 250, 255, 128, 7])
      test('gives back the key stored under an identifier', async () => {
        const store = await fixture.open()
        expect(await store.get('machine-1')).toEqual({ ok: true, value: null })
        expect(await store.put('machine-1', key)).toEqual({ ok: true, value: undefined })
        expect(await store.get('machine-1')).toEqual({ ok: true, value: key })
        expect(await store.get('machine-2')).toEqual({ ok: true, value: null })
      })

      test('replaces a key stored again under the same identifier', async () => {
        const store = await fixture.open()
        await store.put('machine-1', key)
        const next = new Uint8Array([9, 9, 9])
        await store.put('machine-1', next)
        expect(await store.get('machine-1')).toEqual({ ok: true, value: next })
      })

      test('removes a key, and removing a missing key succeeds', async () => {
        const store = await fixture.open()
        await store.put('machine-1', key)
        expect((await store.remove('machine-1')).ok).toBe(true)
        expect(await store.get('machine-1')).toEqual({ ok: true, value: null })
        expect((await store.remove('machine-1')).ok).toBe(true)
      })

      test('fails with KeyStoreUnavailable when its backing is gone', async () => {
        const store = await fixture.broken()
        const put = await store.put('machine-1', key)
        expect(put.ok ? undefined : put.failure._tag).toBe('KeyStoreUnavailable')
        const got = await store.get('machine-1')
        expect(got.ok ? undefined : got.failure._tag).toBe('KeyStoreUnavailable')
      })
    })
  }
}
