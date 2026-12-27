// The services that accept only a client registered with them (ADR 0024, 0064): they show only where
// the server's settings hold the client, then a person signs in through it with the authorization
// code and PKCE, and the tokens refresh through it. Google's authorization server is a fake reached
// only through Wica's `fetch`.

import { expect, test } from 'bun:test'
import { catalogEntry, signsInRegistered } from '../../src/connectors/catalog.ts'
import { registeredRefresh } from '../../src/connectors/registered.ts'
import { connectorClientsSetting } from '../../src/platform/settings.ts'
import { RefreshRefused } from '../../src/secrets/port.ts'
import { GOOGLE_CLIENT, setUp } from './fake-google.ts'

const ids = (body: Record<string, unknown> | null) =>
  ((body?.['entries'] ?? []) as { id: string }[]).map((entry) => entry.id)

test('Google Drive signs in through the settings client with PKCE, and shows only with it', async () => {
  const without = await setUp({})
  const nobody = await without.person('ada')
  const hidden = await nobody('GET', '/api/connectors/catalog')
  expect(ids(hidden.body)).not.toContain('google-drive')
  expect(ids(hidden.body)).toContain('notion')
  expect((hidden.body?.['suites'] ?? []) as unknown[]).toEqual([])
  const refused = await nobody('POST', '/api/connectors', { catalogId: 'google-drive' })
  expect([refused.status, refused.body?.['error']]).toEqual([404, 'NotOffered'])
  await without.wica.close()
  await without.close()

  const t = await setUp()
  const ada = await t.person('ada')
  const catalog = await ada('GET', '/api/connectors/catalog')
  expect(ids(catalog.body)).toContain('google-drive')
  // The secret of the client never reaches the interface.
  expect(JSON.stringify(catalog.body)).not.toContain('s3cret')

  const drive = await ada('POST', '/api/connectors', { catalogId: 'google-drive' })
  expect(drive.status).toBe(201)
  const id = drive.body?.['id'] as string
  const accountId = ((drive.body?.['accounts'] ?? []) as { id: string }[])[0]?.id
  const started = await ada('POST', `/api/connectors/${id}/accounts/${accountId}/sign-in`)
  const authorize = new URL(started.body?.['url'] as string)
  expect(authorize.origin + authorize.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
  expect(Object.fromEntries(authorize.searchParams)).toMatchObject({
    client_id: 'client-1',
    response_type: 'code',
    code_challenge_method: 'S256',
    access_type: 'offline',
    scope:
      'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file',
  })
  const back = await ada('GET', t.google.approve(authorize.href))
  expect(back.location).toBe(`/settings/connectors?connected=${id}`)
  const connectors = await ada('GET', '/api/connectors')
  const listed = (connectors.body?.['connectors'] ?? []) as { accounts: object[] }[]
  expect(listed[0]?.accounts[0]).toMatchObject({ auth: 'oauth', status: 'ready' })
  expect(t.google.seen.at(-1)?.get('client_secret')).toBe('s3cret')
  await t.wica.close()
  await t.close()
})

test('the tokens refresh through the client the settings hold, and stop once it is gone', async () => {
  const t = await setUp()
  const entry = catalogEntry('gmail')
  if (!signsInRegistered(entry)) throw new Error('Gmail signs in through a registered client')
  const current = {
    kind: 'oauth',
    accessToken: 'at-1',
    refreshToken: 'rt-1',
    expiresAt: null,
  } as const
  const without = registeredRefresh(entry, {}, t.google.fetch, () => new Date())
  await expect(without(current)).rejects.toBeInstanceOf(RefreshRefused)
  const refresh = registeredRefresh(
    entry,
    connectorClientsSetting(GOOGLE_CLIENT),
    t.google.fetch,
    () => new Date(),
  )
  expect(await refresh(current)).toMatchObject({ accessToken: 'at-2', refreshToken: 'rt-1' })
  await expect(refresh({ ...current, refreshToken: 'old' })).rejects.toBeInstanceOf(RefreshRefused)
  await t.wica.close()
  await t.close()
})
