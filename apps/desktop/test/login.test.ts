// `wica login` against a real server's OAuth server: the person approves in a scripted browser that
// is signed in to Wica, and the command line then reaches Wica with the tokens it received,
// refreshing them when Wica no longer takes the access token.

import { afterEach, describe, expect, test } from 'bun:test'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import {
  saveTokens,
  signIn,
  tokensFor,
  withTokens,
} from '../../../packages/machine/src/programs/oauth-client/index.ts'
import { startLocalServer, type TestWica } from './fixtures.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

/** The person's browser, signed in to Wica: it follows Wica to its consent and decides. */
const browser = (wica: TestWica, approve: boolean) => async (url: string) => {
  const consent = (await fetch(url, { redirect: 'manual' })).headers.get('location')
  const request = new URL(consent ?? '', wica.url).searchParams.get('request')
  const decided = await fetch(`${wica.url}/oauth/requests/${request}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: wica.cookie },
    body: JSON.stringify({ approve }),
  })
  const { redirect } = (await decided.json()) as { redirect: string }
  await fetch(redirect)
  return true
}

async function startWica() {
  const started = await startLocalServer()
  cleanups.push(started.stop)
  return started
}

describe('wica login', () => {
  test('receives tokens through the browser, with which the client acts as the person', async () => {
    const h = await startWica()
    const shown: string[] = []
    const signedIn = await signIn({
      wica: h.url,
      client: { id: COMMAND_LINE_CLIENT },
      show: (url) => shown.push(url),
      answer: { kind: 'browser', openBrowser: browser(h, true) },
    })
    if (!signedIn.ok) throw new Error(`the sign-in failed: ${signedIn.failure._tag}`)
    expect(shown).toHaveLength(1)

    const client = createWicaClient({
      url: h.url,
      ...withTokens(h.paths.credentials, h.url, signedIn.value),
    })
    expect(await client.session()).toMatchObject({
      ok: true,
      value: { kind: 'person', personId: 'local' },
    })
  })

  test('fails when the person refuses', async () => {
    const h = await startWica()
    const signedIn = await signIn({
      wica: h.url,
      client: { id: COMMAND_LINE_CLIENT },
      show: () => {},
      answer: { kind: 'browser', openBrowser: browser(h, false) },
    })
    expect(signedIn).toEqual({
      ok: false,
      failure: { _tag: 'AccessDenied', error: 'access_denied' },
    })
  })

  test('refreshes and saves the tokens when the access token no longer works', async () => {
    const h = await startWica()
    const signedIn = await signIn({
      wica: h.url,
      client: { id: COMMAND_LINE_CLIENT },
      show: () => {},
      answer: { kind: 'browser', openBrowser: browser(h, true) },
    })
    if (!signedIn.ok) throw new Error('the sign-in failed')
    const stale = { ...signedIn.value, accessToken: 'wica_at_no-longer-valid' }
    await saveTokens(h.paths.credentials, h.url, stale)

    const client = createWicaClient({
      url: h.url,
      ...withTokens(h.paths.credentials, h.url, stale),
    })
    expect((await client.session()).ok).toBe(true)
    const saved = await tokensFor(h.paths.credentials, h.url)
    expect(saved?.accessToken).not.toBe(stale.accessToken)
    // Wica rotates the refresh token: the one used is spent.
    expect(saved?.refreshToken).not.toBe(stale.refreshToken)
  })

  test('two processes that share the credentials do not sign each other out', async () => {
    const h = await startWica()
    const signedIn = await signIn({
      wica: h.url,
      client: { id: COMMAND_LINE_CLIENT },
      show: () => {},
      answer: { kind: 'browser', openBrowser: browser(h, true) },
    })
    if (!signedIn.ok) throw new Error('the sign-in failed')
    const stale = { ...signedIn.value, accessToken: 'wica_at_no-longer-valid' }
    await saveTokens(h.paths.credentials, h.url, stale)
    // Each process read the same tokens when it started.
    const first = createWicaClient({ url: h.url, ...withTokens(h.paths.credentials, h.url, stale) })
    const second = createWicaClient({
      url: h.url,
      ...withTokens(h.paths.credentials, h.url, stale),
    })

    expect((await first.session()).ok).toBe(true)
    expect((await second.session()).ok).toBe(true)
    expect((await first.session()).ok).toBe(true)
  })
})
