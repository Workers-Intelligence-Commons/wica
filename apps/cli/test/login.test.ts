// `wica login` as the person runs it against a real server on the loopback, for a browser on
// this computer or on another.

import { afterEach, describe, expect, test } from 'bun:test'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import {
  login,
  noBrowserHere,
  tokensFor,
} from '@workers-intelligence-commons/wica-machine/programs'
import { withTokens } from '../../../packages/machine/src/programs/oauth-client/index.ts'
import { startLocalServer } from '../../desktop/test/fixtures.ts'
import { cleanAll, cleanup, never, screen } from './fixtures.ts'

afterEach(cleanAll)

async function wica() {
  const started = await startLocalServer()
  cleanup(started.stop)
  return started
}

describe('wica login without a browser', () => {
  test("comes back to Wica's page that shows the code, which the person pastes", async () => {
    const h = await wica()
    const shown = screen()
    const pasted = Promise.withResolvers<string>()
    const signingIn = login({
      credentials: h.paths.credentials,
      wica: h.url,
      browser: false,
      env: {},
      log: shown.log,
      stopped: never,
      read: () => pasted.promise,
    })
    // The person opens the address in a browser signed in to Wica, on any computer, and allows.
    const [, address] = await shown.waitFor(/^ {2}(http\S+)$/m)
    const consent = (await fetch(address!, { redirect: 'manual' })).headers.get('location')
    const request = new URL(consent ?? '', h.url).searchParams.get('request')
    const decided = await fetch(`${h.url}/oauth/requests/${request}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: h.cookie },
      body: JSON.stringify({ approve: true }),
    })
    const page = new URL(((await decided.json()) as { redirect: string }).redirect)
    // The browser lands on the interface's page on Wica itself, never on this computer's loopback.
    expect(`${page.origin}${page.pathname}`).toBe(`${h.url}/sign-in/code`)
    pasted.resolve(page.searchParams.get('code') ?? '')

    expect(await signingIn).toBe(0)
    expect(shown.lines.at(-1)).toBe(
      `The command line is signed in to ${h.url}. Editors reach it with: wica acp --server ${h.url}`,
    )
    const tokens = await tokensFor(h.paths.credentials, h.url)
    if (tokens === null) throw new Error('no tokens were saved')
    const client = createWicaClient({
      url: h.url,
      ...withTokens(h.paths.credentials, h.url, tokens),
    })
    expect(await client.session()).toMatchObject({ ok: true, value: { kind: 'person' } })
  })

  test('over SSH, pastes a code without being asked to', async () => {
    const h = await wica()
    const shown = screen()
    const signingIn = login({
      credentials: h.paths.credentials,
      wica: h.url,
      browser: true,
      env: { SSH_CONNECTION: '10.0.0.2 50000 10.0.0.1 22', DISPLAY: ':0' },
      log: shown.log,
      stopped: never,
      read: async () => '',
      openBrowser: async () => {
        throw new Error('no browser opens over SSH')
      },
    })
    expect(await signingIn).toBe(1)
    expect(shown.lines[0]).toBe(
      'No browser opens here (this is an SSH session): you will paste a code instead.',
    )
    expect(shown.lines.at(-1)).toBe(
      `No code was pasted, so the command line is not signed in to ${h.url}.`,
    )
  })

  test('pastes a code on Linux without a display, and opens a browser with one', () => {
    expect(noBrowserHere({}, 'linux')).toBe('this computer has no display')
    expect(noBrowserHere({ DISPLAY: ':0' }, 'linux')).toBeNull()
    expect(noBrowserHere({ WAYLAND_DISPLAY: 'wayland-0' }, 'linux')).toBeNull()
    expect(noBrowserHere({}, 'darwin')).toBeNull()
  })

  test('waits 10 minutes for the answer unless told otherwise', async () => {
    const h = await wica()
    const shown = screen()
    const stop = Promise.withResolvers<void>()
    const signingIn = login({
      credentials: h.paths.credentials,
      wica: h.url,
      browser: true,
      env: { DISPLAY: ':0' },
      log: shown.log,
      stopped: stop.promise,
      openBrowser: async () => true,
    })
    await shown.waitFor(/^Waiting up to 10 minutes\. /m)
    stop.resolve()
    expect(await signingIn).toBe(1)
  })

  test('stops with a clear message when no answer comes in time', async () => {
    const h = await wica()
    const shown = screen()
    const code = await login({
      credentials: h.paths.credentials,
      wica: h.url,
      browser: true,
      env: { DISPLAY: ':0' },
      log: shown.log,
      stopped: never,
      timeoutMs: 300,
      // A browser opens, and nobody ever allows the command line.
      openBrowser: async () => true,
    })
    expect(code).toBe(1)
    expect(shown.lines.at(-1)).toBe(
      `No answer came from the browser within 0 seconds, so the sign-in stopped. Run wica login ${h.url} again, or wica login ${h.url} --no-browser to allow it from a browser on another computer.`,
    )
    expect(await tokensFor(h.paths.credentials, h.url)).toBeNull()
  })
})
