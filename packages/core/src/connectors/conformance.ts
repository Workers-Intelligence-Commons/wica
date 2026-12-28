import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresConnectorStore } from './adapters/postgres/store.ts'
import { sqliteConnectorStore } from './adapters/sqlite/store.ts'
import type { Connector, ConnectorAccount, ConnectorStore, PendingSignIn } from './port.ts'

type OpenStore = () => Promise<{ store: ConnectorStore; close: () => Promise<void> }>

const t0 = new Date('2026-12-06T10:00:00.123Z')
const t1 = new Date('2026-12-06T10:05:00.456Z')

const account = (
  fields: Partial<ConnectorAccount> & Pick<ConnectorAccount, 'id' | 'connectorId' | 'label'>,
): ConnectorAccount => ({
  auth: 'none',
  status: 'ready',
  client: null,
  createdBy: 'ada',
  createdAt: t0,
  updatedAt: t0,
  ...fields,
})

/** A Connector with one account, which has the Connector's id and its name as label. */
const connector = (fields: Partial<Connector> & Pick<Connector, 'id' | 'name'>): Connector => ({
  url: `https://${fields.name}.example/mcp`,
  catalogId: null,
  machineId: null,
  placement: { owner: { kind: 'person', personId: 'ada' }, visibility: { level: 'private' } },
  accounts: [account({ id: fields.id, connectorId: fields.id, label: fields.name })],
  createdBy: 'ada',
  createdAt: t0,
  updatedAt: t0,
  ...fields,
})

const signIn = (fields: Partial<PendingSignIn> = {}): PendingSignIn => ({
  state: 's1',
  connectorId: 'c1',
  accountId: 'c1',
  personId: 'ada',
  verifier: 'verifier',
  redirectUrl: 'https://wica.example/api/connectors/callback',
  serverUrl: 'https://mcp.example/mcp',
  clientId: 'client-1',
  discovery: '{"authorizationServerUrl":"https://auth.example"}',
  createdAt: t0,
  expiresAt: new Date(t0.getTime() + 600_000),
  ...fields,
})

/** A Connector named `connectorName`, placed by short names: `ada`, `org:acme`, `instance`. */
function placed(id: string, connectorName: string, owner: string, visibility: string): Connector {
  const ownerValue =
    owner === 'instance'
      ? ({ kind: 'instance' } as const)
      : owner.startsWith('org:')
        ? ({ kind: 'organization', organizationId: owner.slice(4) } as const)
        : ({ kind: 'person', personId: owner } as const)
  const visibilityValue =
    visibility === 'instance'
      ? ({ level: 'instance' } as const)
      : visibility.startsWith('org:')
        ? ({ level: 'organization', organizationId: visibility.slice(4) } as const)
        : ({ level: 'private' } as const)
  return connector({
    id,
    name: connectorName,
    placement: { owner: ownerValue, visibility: visibilityValue },
  })
}

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`failed: ${JSON.stringify(result.failure)}`)
  return result.value
}

/** Runs the behavior `ConnectorStore` promises against every adapter of the port. */
export function connectorStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare, { machines: { 'm-laptop': 'ada', 'm-desk': 'ada' } })
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresConnectorStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteConnectorStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteConnectorStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`ConnectorStore on ${name}`, () => {
      test('returns a Connector as created, with every field and its accounts oldest first', async () => {
        const { store, close } = await open()
        const notion = connector({
          id: 'c1',
          name: 'notion',
          catalogId: 'notion',
          placement: {
            owner: { kind: 'organization', organizationId: 'acme' },
            visibility: { level: 'organization', organizationId: 'acme' },
          },
          accounts: [
            account({
              id: 'a2',
              connectorId: 'c1',
              label: 'notion-work',
              auth: 'oauth',
              status: 'sign-in',
              client: { tokenUrl: 'https://auth.example/token', clientId: 'client-1' },
              createdAt: t1,
              updatedAt: t1,
            }),
            account({ id: 'a1', connectorId: 'c1', label: 'notion', auth: 'key' }),
          ],
        })
        expect(await store.get('c1')).toEqual({ ok: true, value: null })
        expect(await store.create(notion)).toEqual({ ok: true, value: notion })
        expect(await store.get('c1')).toEqual({
          ok: true,
          value: { ...notion, accounts: notion.accounts.toReversed() },
        })
        await close()
      })

      test('holds one name per owner, and the same name under different owners', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        const twin = connector({
          id: 'c2',
          name: 'notion',
          accounts: [account({ id: 'a2', connectorId: 'c2', label: 'other' })],
        })
        expect(await store.create(twin)).toEqual({
          ok: false,
          failure: { _tag: 'NameTaken', name: 'notion' },
        })
        const bobs = connector({
          id: 'c3',
          name: 'notion',
          placement: {
            owner: { kind: 'person', personId: 'bob' },
            visibility: { level: 'private' },
          },
        })
        expect(await store.create(bobs)).toEqual({ ok: true, value: bobs })
        expect(await store.get('c2')).toEqual({ ok: true, value: null })
        await close()
      })

      test('holds one label per Connector, and creates nothing on a taken one', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        value(await store.addAccount(account({ id: 'a1w', connectorId: 'c1', label: 'work' })))
        // Another Connector of the same owner may hold the same labels (ADR 0024).
        const linear = connector({
          id: 'c2',
          name: 'linear',
          accounts: [
            account({ id: 'a2', connectorId: 'c2', label: 'notion' }),
            account({ id: 'a3', connectorId: 'c2', label: 'work' }),
          ],
        })
        expect(await store.create(linear)).toEqual({ ok: true, value: linear })
        // Two accounts of one Connector never share a label; that Connector is not kept.
        const twice = connector({
          id: 'c3',
          name: 'github',
          accounts: [
            account({ id: 'a4', connectorId: 'c3', label: 'work' }),
            account({ id: 'a5', connectorId: 'c3', label: 'work' }),
          ],
        })
        expect(await store.create(twice)).toEqual({
          ok: false,
          failure: { _tag: 'LabelTaken', label: 'work' },
        })
        expect(await store.get('c3')).toEqual({ ok: true, value: null })
        // Nothing of it holds a label either.
        expect(value(await store.create(connector({ id: 'c4', name: 'github' }))).id).toBe('c4')
        expect(
          value(await store.addAccount(account({ id: 'a6', connectorId: 'c4', label: 'work' })))
            .label,
        ).toBe('work')
        expect(
          await store.addAccount(account({ id: 'a7', connectorId: 'c4', label: 'work' })),
        ).toEqual({ ok: false, failure: { _tag: 'LabelTaken', label: 'work' } })
        await close()
      })

      test('changes the fields a patch names and dates the change, its accounts untouched', async () => {
        const { store, close } = await open()
        const created = value(await store.create(connector({ id: 'c1', name: 'notion' })))
        const changed = value(
          await store.update(
            'c1',
            { name: 'notes', url: 'https://other.example/mcp', visibility: { level: 'instance' } },
            t1,
          ),
        )
        const expected = connector({
          id: 'c1',
          name: 'notes',
          url: 'https://other.example/mcp',
          placement: {
            owner: { kind: 'person', personId: 'ada' },
            visibility: { level: 'instance' },
          },
          accounts: created.accounts,
          updatedAt: t1,
        })
        expect(changed).toEqual(expected)
        expect(await store.get('c1')).toEqual({ ok: true, value: expected })
        await close()
      })

      test('keeps the machine a Connector is reached through, by its identifier, until a patch changes or drops it', async () => {
        const { store, close } = await open()
        const notes = connector({ id: 'c1', name: 'notes', machineId: 'm-laptop' })
        expect(await store.create(notes)).toEqual({ ok: true, value: notes })
        expect(value(await store.get('c1'))?.machineId).toBe('m-laptop')
        // A patch that does not name the machine keeps it.
        expect(value(await store.update('c1', { name: 'notebook' }, t1)).machineId).toBe('m-laptop')
        expect(value(await store.update('c1', { machineId: 'm-desk' }, t1)).machineId).toBe(
          'm-desk',
        )
        expect(value(await store.get('c1'))?.machineId).toBe('m-desk')
        expect(value(await store.update('c1', { machineId: null }, t1)).machineId).toBeNull()
        expect(value(await store.get('c1'))?.machineId).toBeNull()
        await close()
      })

      test('refuses a rename onto a name the owner holds, and an unknown Connector', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        value(await store.create(connector({ id: 'c2', name: 'github' })))
        expect(await store.update('c2', { name: 'notion' }, t1)).toEqual({
          ok: false,
          failure: { _tag: 'NameTaken', name: 'notion' },
        })
        expect(value(await store.get('c2'))?.name).toBe('github')
        // Keeping its own name is no conflict.
        expect(value(await store.update('c1', { name: 'notion' }, t1)).name).toBe('notion')
        expect(await store.update('nope', { name: 'x' }, t1)).toEqual({
          ok: false,
          failure: { _tag: 'UnknownConnector', connectorId: 'nope' },
        })
        await close()
      })

      test('adds, changes and removes accounts, keeping one at least', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        const work = account({ id: 'a2', connectorId: 'c1', label: 'work', createdAt: t1 })
        expect(await store.addAccount(work)).toEqual({ ok: true, value: work })
        expect(
          await store.addAccount(account({ id: 'a3', connectorId: 'nope', label: 'x' })),
        ).toEqual({ ok: false, failure: { _tag: 'UnknownConnector', connectorId: 'nope' } })
        expect(
          await store.addAccount(account({ id: 'a3', connectorId: 'c1', label: 'work' })),
        ).toEqual({ ok: false, failure: { _tag: 'LabelTaken', label: 'work' } })

        const signedIn = value(
          await store.updateAccount(
            'a2',
            {
              label: 'office',
              auth: 'oauth',
              status: 'ready',
              client: { tokenUrl: 'https://auth.example/token', clientId: 'x' },
            },
            t1,
          ),
        )
        const expected = account({
          id: 'a2',
          connectorId: 'c1',
          label: 'office',
          auth: 'oauth',
          client: { tokenUrl: 'https://auth.example/token', clientId: 'x' },
          createdAt: t1,
          updatedAt: t1,
        })
        expect(signedIn).toEqual(expected)
        expect(value(await store.get('c1'))?.accounts.map((a) => a.id)).toEqual(['c1', 'a2'])
        expect(value(await store.get('c1'))?.accounts[1]).toEqual(expected)
        const cleared = value(
          await store.updateAccount('a2', { client: null, status: 'sign-in' }, t1),
        )
        expect([cleared.client, cleared.status, cleared.label]).toEqual([null, 'sign-in', 'office'])
        expect(await store.updateAccount('a2', { label: 'notion' }, t1)).toEqual({
          ok: false,
          failure: { _tag: 'LabelTaken', label: 'notion' },
        })
        // Keeping its own label is no conflict.
        expect(value(await store.updateAccount('a2', { label: 'office' }, t1)).label).toBe('office')
        expect(await store.updateAccount('nope', { label: 'x' }, t1)).toEqual({
          ok: false,
          failure: { _tag: 'UnknownAccount', accountId: 'nope' },
        })

        expect(await store.removeAccount('c1')).toEqual({ ok: true, value: true })
        expect(await store.removeAccount('c1')).toEqual({ ok: true, value: false })
        expect(await store.removeAccount('a2')).toEqual({
          ok: false,
          failure: { _tag: 'LastAccount', accountId: 'a2' },
        })
        expect(value(await store.get('c1'))?.accounts.map((a) => a.id)).toEqual(['a2'])
        // A removed account's label is free again.
        expect(
          value(await store.addAccount(account({ id: 'a4', connectorId: 'c1', label: 'notion' })))
            .label,
        ).toBe('notion')
        await close()
      })

      test('lists what an audience may see: its own, its organizations’ and the instance’s', async () => {
        const { store, close } = await open()
        for (const c of [
          placed('c1', 'mine', 'ada', 'private'),
          placed('c2', 'bobs', 'bob', 'private'),
          placed('c3', 'shared-by-bob', 'bob', 'org:acme'),
          placed('c4', 'acme', 'org:acme', 'org:acme'),
          placed('c5', 'beta', 'org:beta', 'org:beta'),
          placed('c6', 'everyone', 'instance', 'instance'),
          placed('c7', 'bob-to-all', 'bob', 'instance'),
        ])
          value(await store.create(c))
        value(
          await store.addAccount(
            account({ id: 'a8', connectorId: 'c1', label: 'second', createdAt: t1 }),
          ),
        )
        const seen = value(await store.visibleTo({ personId: 'ada', organizationIds: ['acme'] }))
        expect(seen.map((c) => c.id)).toEqual(['c4', 'c7', 'c6', 'c1', 'c3'])
        expect(seen.map((c) => c.accounts.map((a) => a.id))).toEqual([
          ['c4'],
          ['c7'],
          ['c6'],
          ['c1', 'a8'],
          ['c3'],
        ])
        const alone = value(await store.visibleTo({ personId: 'eve', organizationIds: [] }))
        expect(alone.map((c) => c.id)).toEqual(['c7', 'c6'])
        await close()
      })

      test('lists more Connectors than a statement of D1 takes parameters, each with its accounts', async () => {
        const { store, close } = await open()
        const ids = Array.from({ length: 150 }, (_, i) => `c${String(i).padStart(3, '0')}`)
        for (const id of ids)
          value(await store.create(placed(id, `n${id}`, 'instance', 'instance')))
        const seen = value(await store.visibleTo({ personId: 'ada', organizationIds: [] }))
        expect(seen.map((c) => c.id)).toEqual(ids)
        expect(seen.every((c) => c.accounts.length === 1 && c.accounts[0]?.id === c.id)).toBe(true)
        await close()
      })

      test('removes a Connector with its accounts and their pending sign-ins', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        value(await store.addAccount(account({ id: 'a2', connectorId: 'c1', label: 'work' })))
        value(await store.putSignIn(signIn()))
        value(await store.putSignIn(signIn({ state: 's2', accountId: 'a2' })))
        expect(await store.remove('c1')).toEqual({ ok: true, value: true })
        expect(await store.remove('c1')).toEqual({ ok: true, value: false })
        expect(await store.get('c1')).toEqual({ ok: true, value: null })
        expect(await store.takeSignIn('s1', t0)).toEqual({ ok: true, value: null })
        expect(await store.takeSignIn('s2', t0)).toEqual({ ok: true, value: null })
        // Its name is free again.
        value(await store.create(connector({ id: 'c2', name: 'notion' })))
        await close()
      })

      test('removes the pending sign-ins of a removed account only', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        value(await store.addAccount(account({ id: 'a2', connectorId: 'c1', label: 'work' })))
        value(await store.putSignIn(signIn()))
        value(await store.putSignIn(signIn({ state: 's2', accountId: 'a2' })))
        value(await store.removeAccount('a2'))
        expect(await store.takeSignIn('s2', t0)).toEqual({ ok: true, value: null })
        expect(await store.takeSignIn('s1', t0)).toEqual({ ok: true, value: signIn() })
        await close()
      })

      test('gives a sign-in back once, and never once it expired', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        value(await store.putSignIn(signIn()))
        value(await store.putSignIn(signIn({ state: 's2', expiresAt: t1 })))
        expect(await store.takeSignIn('s1', t0)).toEqual({ ok: true, value: signIn() })
        expect(await store.takeSignIn('s1', t0)).toEqual({ ok: true, value: null })
        expect(await store.takeSignIn('s2', t1)).toEqual({ ok: true, value: null })
        expect(await store.takeSignIn('unknown', t0)).toEqual({ ok: true, value: null })
        await close()
      })
    })
  }
}
