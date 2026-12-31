import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { awsKmsMasterKey } from './adapters/aws-kms/master-key.ts'
import { environmentMasterKey } from './adapters/environment/master-key.ts'
import { keychainMasterKey, type Keychain } from './adapters/keychain/master-key.ts'
import { postgresSecretStore } from './adapters/postgres/store.ts'
import { sqliteSecretStore } from './adapters/sqlite/store.ts'
import type { MasterKey, SealedSecret, SecretRef, SecretStore } from './port.ts'

type Open<T> = () => Promise<{ subject: T; close: () => Promise<void> }>

const sealed = (n: number, masterKeyId = 'master-a'): SealedSecret => ({
  kind: 'oauth',
  nonce: `nonce-${n}`,
  ciphertext: `ciphertext-${n}`,
  dataKey: { masterKeyId, wrapped: `wrapped-${n}` },
})

const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 10, minute, 0, 123))

const alice: SecretRef = { owner: { kind: 'person', personId: 'alice' }, name: 'model:anthropic' }

/** Runs the behavior `SecretStore` promises against every adapter of the port. */
export function secretStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
  const adapters: Record<string, Open<SecretStore>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { subject: postgresSecretStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { subject: sqliteSecretStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { subject: sqliteSecretStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`SecretStore on ${name}`, () => {
      test('stores a secret at version 1, then each write replaces it at the next version', async () => {
        const { subject: store, close } = await open()
        expect(await store.get(alice)).toEqual({ ok: true, value: null })
        const first = { ref: alice, ...sealed(1), version: 1, createdAt: at(0), updatedAt: at(0) }
        expect(await store.put(alice, sealed(1), at(0))).toEqual({ ok: true, value: first })
        const second = { ...first, ...sealed(2), version: 2, updatedAt: at(5) }
        expect(await store.put(alice, sealed(2), at(5))).toEqual({ ok: true, value: second })
        expect(await store.get(alice)).toEqual({ ok: true, value: second })
        await close()
      })

      test('keeps the first of two secrets that Wica makes at once under one name', async () => {
        const { subject: store, close } = await open()
        const made = await Promise.all(
          [1, 2, 3].map((n) => store.putFirst(alice, sealed(n), at(n))),
        )
        expect(made.filter((it) => it.ok && it.value)).toHaveLength(1)
        const first = made.findIndex((it) => it.ok && it.value) + 1
        const kept = { ref: alice, ...sealed(first), version: 1 }
        const dates = { createdAt: at(first), updatedAt: at(first) }
        expect(await store.get(alice)).toEqual({ ok: true, value: { ...kept, ...dates } })
        expect(await store.putFirst(alice, sealed(9), at(9))).toEqual({ ok: true, value: false })
        expect(await store.get(alice)).toEqual({ ok: true, value: { ...kept, ...dates } })
        await close()
      })

      test('lists the secrets of one owner only, by name', async () => {
        const { subject: store, close } = await open()
        const refs: SecretRef[] = [
          { owner: { kind: 'person', personId: 'x' }, name: 'b' },
          { owner: { kind: 'person', personId: 'x' }, name: 'a' },
          { owner: { kind: 'organization', organizationId: 'x' }, name: 'a' },
          { owner: { kind: 'instance' }, name: 'a' },
        ]
        for (const [i, ref] of refs.entries()) await store.put(ref, sealed(i), at(i))
        const names = async (owner: SecretRef['owner']) => {
          const listed = await store.list(owner)
          return listed.ok ? listed.value.map((s) => [s.ref.owner, s.ref.name]) : listed
        }
        expect(await names({ kind: 'person', personId: 'x' })).toEqual([
          [{ kind: 'person', personId: 'x' }, 'a'],
          [{ kind: 'person', personId: 'x' }, 'b'],
        ])
        expect(await names({ kind: 'organization', organizationId: 'x' })).toEqual([
          [{ kind: 'organization', organizationId: 'x' }, 'a'],
        ])
        expect(await names({ kind: 'instance' })).toEqual([[{ kind: 'instance' }, 'a']])
        expect(await names({ kind: 'person', personId: 'y' })).toEqual([])
        await close()
      })

      test('removes a secret, and says when there was none', async () => {
        const { subject: store, close } = await open()
        await store.put(alice, sealed(1), at(0))
        expect(await store.remove(alice)).toEqual({ ok: true, value: true })
        expect(await store.get(alice)).toEqual({ ok: true, value: null })
        expect(await store.remove(alice)).toEqual({ ok: true, value: false })
        await close()
      })

      test('gives the refresh to one claim at a time, and only at the version it saw', async () => {
        const { subject: store, close } = await open()
        await store.put(alice, sealed(1), at(0))
        expect(await store.claimRefresh(alice, 2, 'c0', at(1), at(2))).toEqual({
          ok: true,
          value: false,
        })
        expect(await store.claimRefresh(alice, 1, 'c1', at(1), at(2))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.claimRefresh(alice, 1, 'c2', at(1), at(2))).toEqual({
          ok: true,
          value: false,
        })
        // A claim whose time ran out goes to the next one.
        expect(await store.claimRefresh(alice, 1, 'c3', at(2), at(3))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.completeRefresh(alice, 'c1', sealed(9), at(2))).toEqual({
          ok: true,
          value: null,
        })
        const done = await store.completeRefresh(alice, 'c3', sealed(3), at(2))
        expect(done).toEqual({
          ok: true,
          value: { ref: alice, ...sealed(3), version: 2, createdAt: at(0), updatedAt: at(2) },
        })
        // The completed refresh drops its claim.
        expect(await store.claimRefresh(alice, 2, 'c4', at(2), at(3))).toEqual({
          ok: true,
          value: true,
        })
        await close()
      })

      test('lets a released claim and a write free the refresh', async () => {
        const { subject: store, close } = await open()
        await store.put(alice, sealed(1), at(0))
        await store.claimRefresh(alice, 1, 'c1', at(1), at(2))
        await store.releaseRefresh(alice, 'other')
        expect(await store.claimRefresh(alice, 1, 'c2', at(1), at(2))).toEqual({
          ok: true,
          value: false,
        })
        await store.releaseRefresh(alice, 'c1')
        expect(await store.claimRefresh(alice, 1, 'c2', at(1), at(2))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.get(alice)).toMatchObject({
          ok: true,
          value: { version: 1, ...sealed(1) },
        })
        await store.put(alice, sealed(4), at(1))
        expect(await store.completeRefresh(alice, 'c2', sealed(5), at(1))).toEqual({
          ok: true,
          value: null,
        })
        expect(await store.claimRefresh(alice, 2, 'c3', at(1), at(2))).toEqual({
          ok: true,
          value: true,
        })
        await close()
      })

      test('rewraps a data key at the version it saw, without a new version', async () => {
        const { subject: store, close } = await open()
        const bob: SecretRef = { owner: { kind: 'person', personId: 'bob' }, name: 'k' }
        await store.put(alice, sealed(1, 'master-a'), at(0))
        await store.put(bob, sealed(2, 'master-b'), at(0))
        const others = await store.wrappedByOthers('master-b')
        expect(others.ok && others.value.map((s) => s.ref)).toEqual([alice])
        const dataKey = { masterKeyId: 'master-b', wrapped: 'rewrapped' }
        expect(await store.rewrap(alice, 2, dataKey)).toEqual({ ok: true, value: false })
        expect(await store.rewrap(alice, 1, dataKey)).toEqual({ ok: true, value: true })
        expect(await store.get(alice)).toEqual({
          ok: true,
          value: {
            ref: alice,
            ...sealed(1),
            dataKey,
            version: 1,
            createdAt: at(0),
            updatedAt: at(0),
          },
        })
        expect(await store.wrappedByOthers('master-b')).toEqual({ ok: true, value: [] })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { subject: store, close } = await open()
        await close()
        const result = await store.put(alice, sealed(1), at(0))
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}

/** The fakes the master key adapters reach in place of real services. */
export type MasterKeyBackends = {
  /** A `fetch` that answers like the AWS KMS API, with its own keys. */
  readonly kms: () => typeof fetch
  /** An empty keychain. */
  readonly keychain: () => Keychain
}

const key = (byte: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(byte)))

/** Runs the behavior `MasterKey` promises against every adapter of the port. */
export function masterKeyConformance(backends: MasterKeyBackends): void {
  const adapters: Record<string, () => MasterKey> = {
    environment: () => environmentMasterKey({ current: key(1), previous: [key(2)] }),
    'aws-kms': () =>
      awsKmsMasterKey({
        endpoint: 'https://kms.eu-west-3.amazonaws.com',
        keyId: 'alias/wica',
        fetch: backends.kms(),
      }),
    keychain: () =>
      keychainMasterKey({ keychain: backends.keychain(), service: 'wica', name: 'master-key' }),
  }
  for (const [name, make] of Object.entries(adapters)) {
    describe(`MasterKey on ${name}`, () => {
      const dataKey = crypto.getRandomValues(new Uint8Array(32))

      test('unwraps what it wrapped, under its current identifier, without showing the key', async () => {
        const master = make()
        const current = await master.currentId()
        const wrapped = await master.wrap(dataKey)
        if (!current.ok || !wrapped.ok) throw new Error('the master key did not answer')
        expect(wrapped.value.masterKeyId).toBe(current.value)
        expect(wrapped.value.wrapped).not.toContain(btoa(String.fromCharCode(...dataKey)))
        expect(await master.unwrap(wrapped.value)).toEqual({ ok: true, value: dataKey })
      })

      test('wraps the same data key differently each time', async () => {
        const master = make()
        const first = await master.wrap(dataKey)
        const second = await master.wrap(dataKey)
        expect(first.ok && second.ok && first.value.wrapped !== second.value.wrapped).toBe(true)
      })

      test('rejects a wrapped key that was changed', async () => {
        const master = make()
        const wrapped = await master.wrap(dataKey)
        if (!wrapped.ok) throw new Error('the master key did not answer')
        const text = wrapped.value.wrapped
        const flipped = `${text.slice(0, 20)}${text[20] === 'A' ? 'B' : 'A'}${text.slice(21)}`
        const result = await master.unwrap({ ...wrapped.value, wrapped: flipped })
        expect(result.ok ? undefined : result.failure._tag).toBe('WrappedKeyRejected')
      })
    })
  }
}
