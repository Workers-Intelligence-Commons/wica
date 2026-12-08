import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresConnectorStore } from './adapters/postgres/store.ts'
import { sqliteConnectorStore } from './adapters/sqlite/store.ts'
import type { Connector, ConnectorStore, PendingSignIn } from './port.ts'

type OpenStore = () => Promise<{ store: ConnectorStore; close: () => Promise<void> }>

const t0 = new Date('2026-12-06T10:00:00.123Z')
const t1 = new Date('2026-12-06T10:05:00.456Z')

const connector = (fields: Partial<Connector> & Pick<Connector, 'id' | 'name'>): Connector => ({
  url: `https://${fields.name}.example/mcp`,
  placement: { owner: { kind: 'person', personId: 'ada' }, visibility: { level: 'private' } },
  auth: 'none',
  status: 'ready',
  client: null,
  createdBy: 'ada',
  createdAt: t0,
  updatedAt: t0,
  ...fields,
})

const signIn = (fields: Partial<PendingSignIn> = {}): PendingSignIn => ({
  state: 's1',
  connectorId: 'c1',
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
export function connectorStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresConnectorStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteConnectorStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`ConnectorStore on ${name}`, () => {
      test('returns a Connector as created, with every field', async () => {
        const { store, close } = await open()
        const notion = connector({
          id: 'c1',
          name: 'notion',
          placement: {
            owner: { kind: 'organization', organizationId: 'acme' },
            visibility: { level: 'organization', organizationId: 'acme' },
          },
          auth: 'oauth',
          status: 'sign-in',
          client: { tokenUrl: 'https://auth.example/token', clientId: 'client-1' },
        })
        expect(await store.get('c1')).toEqual({ ok: true, value: null })
        expect(await store.create(notion)).toEqual({ ok: true, value: notion })
        expect(await store.get('c1')).toEqual({ ok: true, value: notion })
        await close()
      })

      test('holds one name per owner, and the same name under different owners', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        expect(await store.create(connector({ id: 'c2', name: 'notion' }))).toEqual({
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

      test('changes the fields a patch names and dates the change', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        const changed = value(
          await store.update(
            'c1',
            {
              name: 'notes',
              auth: 'oauth',
              status: 'sign-in',
              client: { tokenUrl: 'https://auth.example/token', clientId: 'x' },
              placement: {
                owner: { kind: 'person', personId: 'ada' },
                visibility: { level: 'instance' },
              },
            },
            t1,
          ),
        )
        const expected = connector({
          id: 'c1',
          name: 'notes',
          url: 'https://notion.example/mcp',
          auth: 'oauth',
          status: 'sign-in',
          client: { tokenUrl: 'https://auth.example/token', clientId: 'x' },
          placement: {
            owner: { kind: 'person', personId: 'ada' },
            visibility: { level: 'instance' },
          },
          updatedAt: t1,
        })
        expect(changed).toEqual(expected)
        expect(await store.get('c1')).toEqual({ ok: true, value: expected })
        const cleared = value(await store.update('c1', { client: null, status: 'ready' }, t1))
        expect(cleared.client).toBeNull()
        expect(cleared.name).toBe('notes')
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
        expect((await store.get('c2')).ok && value(await store.get('c2'))?.name).toBe('github')
        // Keeping its own name is no conflict.
        expect(value(await store.update('c1', { name: 'notion' }, t1)).name).toBe('notion')
        expect(await store.update('nope', { name: 'x' }, t1)).toEqual({
          ok: false,
          failure: { _tag: 'UnknownConnector', connectorId: 'nope' },
        })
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
        const seen = value(await store.visibleTo({ personId: 'ada', organizationIds: ['acme'] }))
        expect(seen.map((c) => c.id)).toEqual(['c4', 'c7', 'c6', 'c1', 'c3'])
        const alone = value(await store.visibleTo({ personId: 'eve', organizationIds: [] }))
        expect(alone.map((c) => c.id)).toEqual(['c7', 'c6'])
        await close()
      })

      test('removes a Connector with its pending sign-ins', async () => {
        const { store, close } = await open()
        value(await store.create(connector({ id: 'c1', name: 'notion' })))
        value(await store.putSignIn(signIn()))
        expect(await store.remove('c1')).toEqual({ ok: true, value: true })
        expect(await store.remove('c1')).toEqual({ ok: true, value: false })
        expect(await store.get('c1')).toEqual({ ok: true, value: null })
        expect(await store.takeSignIn('s1', t0)).toEqual({ ok: true, value: null })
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
