// A suite connects several services of one vendor with one sign-in (ADR 0062), and the services that
// accept only a registered client show only where the server's settings hold it (ADR 0064). Google's
// authorization server is a fake reached only through Wica's `fetch`.

import { expect, test } from 'bun:test'
import { CONNECTOR_CATALOG, catalogSuite, suiteScopes } from '../../src/connectors/catalog.ts'
import { GOOGLE_CLIENT, setUp } from './fake-google.ts'

type Body = Record<string, unknown> | null
type Listed = {
  name: string
  catalogId: string
  accounts: { id: string; status: string; auth: string }[]
}

const connectorsOf = async (
  ask: Awaited<ReturnType<Awaited<ReturnType<typeof setUp>>['person']>>,
) => ((await ask('GET', '/api/connectors')).body?.['connectors'] ?? []) as Listed[]
const idsOf = (body: Body, key: 'entries' | 'suites') =>
  ((body?.[key] ?? []) as { id: string }[]).map((it) => it.id)

const SERVICES = [
  'gmail',
  'google-calendar',
  'google-drive',
  'google-docs',
  'google-sheets',
  'google-slides',
  'google-chat',
  'google-tasks',
  'google-people',
]

test('connecting the Google suite once makes one Connector per service, signed in with the scopes of all', async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  const made = await ada('POST', '/api/connectors', { catalogId: 'google-workspace' })
  expect(made.status).toBe(201)
  const all = await connectorsOf(ada)
  expect(all.map((c) => c.name).toSorted()).toEqual([...SERVICES].toSorted())
  expect(all.map((c) => c.accounts.map((a) => a.status))).toEqual(SERVICES.map(() => ['sign-in']))

  const first = all.find((c) => c.name === 'gmail') as Listed
  const started = await ada(
    'POST',
    `/api/connectors/${(made.body as { id: string }).id}/accounts/${first.accounts[0]?.id}/sign-in`,
    { suite: true },
  )
  const authorize = new URL(started.body?.['url'] as string)
  const asked = (authorize.searchParams.get('scope') ?? '').split(' ')
  const suite = catalogSuite('google-workspace')
  if (!suite) throw new Error('the catalog has the suite')
  // The consent page lists the access of every service, each scope once.
  expect(asked).toEqual([...suiteScopes(suite)])
  for (const scope of [
    'gmail.modify',
    'drive.file',
    'documents',
    'spreadsheets',
    'presentations',
    'chat.messages.create',
    'tasks',
    'contacts.readonly',
    'calendar.events',
  ])
    expect(asked).toContain(`https://www.googleapis.com/auth/${scope}`)
  expect(new Set(asked).size).toBe(asked.length)

  const back = await ada('GET', t.google.approve(authorize.href))
  expect(back.status).toBe(303)
  const signed = await connectorsOf(ada)
  expect(signed.map((c) => c.accounts.map((a) => [a.status, a.auth]))).toEqual(
    SERVICES.map(() => [['ready', 'oauth']]),
  )
  // One consent, one code, one exchange: every account holds the tokens it gave.
  expect(
    t.google.seen.filter((form) => form.get('grant_type') === 'authorization_code'),
  ).toHaveLength(1)
  await t.wica.close()
  await t.close()
})

test('a service of the suite still connects alone, with its own scopes and no other account', async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  const docs = await ada('POST', '/api/connectors', { catalogId: 'google-docs' })
  const id = docs.body?.['id'] as string
  const account = ((docs.body?.['accounts'] ?? []) as { id: string }[])[0]?.id
  const started = await ada('POST', `/api/connectors/${id}/accounts/${account}/sign-in`)
  const asked = (new URL(started.body?.['url'] as string).searchParams.get('scope') ?? '').split(
    ' ',
  )
  expect(asked.toSorted()).toEqual(
    ['drive.readonly', 'drive.file', 'documents.readonly', 'documents']
      .map((scope) => `https://www.googleapis.com/auth/${scope}`)
      .toSorted(),
  )
  // Even with a service waiting beside it, a sign-in that asked for no suite signs in one account.
  await ada('POST', '/api/connectors', { catalogId: 'gmail' })
  const again = await ada('POST', `/api/connectors/${id}/accounts/${account}/sign-in`)
  await ada('GET', t.google.approve(again.body?.['url'] as string))
  const states = Object.fromEntries(
    (await connectorsOf(ada)).map((c) => [c.name, c.accounts[0]?.status]),
  )
  expect(states).toEqual({ 'google-docs': 'ready', gmail: 'sign-in' })
  await t.wica.close()
  await t.close()
})

test('a service Ada connected before joins the suite instead of making a second Connector', async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  await ada('POST', '/api/connectors', { catalogId: 'gmail' })
  const made = await ada('POST', '/api/connectors', { catalogId: 'google-workspace' })
  expect(made.status).toBe(201)
  const all = await connectorsOf(ada)
  expect(all).toHaveLength(SERVICES.length)
  expect(all.find((c) => c.name === 'gmail')?.accounts).toHaveLength(1)
  await t.wica.close()
  await t.close()
})

test('a service whose client the settings lack does not show, and shows once they hold it', async () => {
  const without = await setUp({})
  const ada = await without.person('ada')
  const hidden = (await ada('GET', '/api/connectors/catalog')).body
  expect(idsOf(hidden, 'suites')).toEqual([])
  for (const id of [...SERVICES, 'asana']) expect(idsOf(hidden, 'entries')).not.toContain(id)
  // Nothing is made for a suite that cannot sign in.
  const refused = await ada('POST', '/api/connectors', { catalogId: 'google-workspace' })
  expect([refused.status, refused.body?.['error']]).toEqual([404, 'NotOffered'])
  expect(await connectorsOf(ada)).toEqual([])
  await without.wica.close()
  await without.close()

  const has = await setUp({
    ...GOOGLE_CLIENT,
    WICA_CONNECTOR_ASANA_CLIENT_ID: 'asana-id',
    WICA_CONNECTOR_ASANA_CLIENT_SECRET: 'asana-secret',
  })
  const bea = await has.person('bea')
  const shown = (await bea('GET', '/api/connectors/catalog')).body
  expect(idsOf(shown, 'suites')).toEqual(['google-workspace'])
  for (const id of [...SERVICES, 'asana']) expect(idsOf(shown, 'entries')).toContain(id)
  const asana = ((shown?.['entries'] ?? []) as { id: string; signIn: string[] }[]).find(
    (it) => it.id === 'asana',
  )
  expect(asana?.signIn).toEqual(['registered-oauth'])
  await has.wica.close()
  await has.close()
})

/** The sign-ins GitHub shows on a server with these settings. */
const signInOf = async (settings: Record<string, string>) => {
  const t = await setUp(settings)
  const ada = await t.person('ada')
  const entries = ((await ada('GET', '/api/connectors/catalog')).body?.['entries'] ?? []) as {
    id: string
    signIn: string[]
  }[]
  await t.wica.close()
  await t.close()
  return entries.find((it) => it.id === 'github')?.signIn
}

test('a service that takes a key shows with the key only until its client is set', async () => {
  expect(await signInOf({})).toEqual(['key'])
  expect(
    await signInOf({
      WICA_CONNECTOR_GITHUB_CLIENT_ID: 'gh-id',
      WICA_CONNECTOR_GITHUB_CLIENT_SECRET: 'gh-secret',
    }),
  ).toEqual(['key', 'registered-oauth'])
})

test('the suite names only services of the catalog, which share one vendor', () => {
  const suite = catalogSuite('google-workspace')
  expect(suite?.services).toEqual(SERVICES)
  const vendors = new Set(
    suite?.services.map(
      (id) => CONNECTOR_CATALOG.find((entry) => entry.id === id)?.registered?.vendor,
    ),
  )
  expect([...vendors]).toEqual(['google'])
})
