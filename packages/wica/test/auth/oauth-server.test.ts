import { describe, expect, test } from 'bun:test'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import { acceptableRedirect, redirectMatches } from '../../src/auth/oauth-server.ts'
import { pkceChallenge } from '../../src/auth/tokens.ts'
import { signInAs, trustingMethod } from './fake-method.ts'
import { browserOf, WICA, testWica } from './harness.ts'

const verifier = 'a-verifier-of-forty-three-characters-or-more-0123'

async function setup() {
  const { fetch } = await testWica([trustingMethod()])
  const browser = browserOf({ 'wica.test': fetch })
  const { personId } = (await (await browser.fetch(signInAs('ada'))).json()) as { personId: string }
  return { fetch, browser, personId }
}

/** Registers a public client, as an MCP client does. */
async function register(fetch: (r: Request) => Response | Promise<Response>, body: unknown) {
  const response = await fetch(
    new Request(`${WICA}/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

const token = (fetch: (r: Request) => Response | Promise<Response>, form: Record<string, string>) =>
  fetch(new Request(`${WICA}/oauth/token`, { method: 'POST', body: new URLSearchParams(form) }))

/** Runs the flow up to the code: authorize, the person's approval, the redirect. */
async function authorize(
  browser: ReturnType<typeof browserOf>,
  clientId: string,
  redirectUri: string,
  approve = true,
  named = 'Editor',
) {
  const url = new URL(`${WICA}/oauth/authorize`)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256',
    state: 'st',
    scope: 'wica',
  }).toString()
  const consent = new URL((await browser.fetch(new Request(url))).headers.get('location') ?? '')
  expect(consent.pathname).toBe('/oauth/consent')
  const id = consent.searchParams.get('request') ?? ''
  const shown = (await (
    await browser.fetch(new Request(`${WICA}/oauth/requests/${id}`))
  ).json()) as {
    client: { name: string }
  }
  expect(shown.client.name).toBe(named)
  const decided = await browser.fetch(
    new Request(`${WICA}/oauth/requests/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approve }),
    }),
  )
  return new URL(((await decided.json()) as { redirect: string }).redirect)
}

describe('the command line of Wica', () => {
  test('signs in as itself without registering, to this computer or a page of Wica only', async () => {
    const { fetch, browser, personId } = await setup()
    const back = 'http://127.0.0.1:4312/wica-sign-in/any'
    const answered = await authorize(browser, COMMAND_LINE_CLIENT, back, true, 'Wica command line')
    const issued = (await (
      await token(fetch, {
        grant_type: 'authorization_code',
        code: answered.searchParams.get('code') ?? '',
        code_verifier: verifier,
        client_id: COMMAND_LINE_CLIENT,
        redirect_uri: back,
      })
    ).json()) as { access_token: string }
    const found = await fetch(
      new Request(`${WICA}/auth/session`, {
        headers: { authorization: `Bearer ${issued.access_token}` },
      }),
    )
    expect(await found.json()).toMatchObject({ principal: { personId, credential: 'oauth' } })
    for (const [to, status] of [
      [`${WICA}/sign-in/code`, 302],
      ['https://evil.example/callback', 400],
    ] as const) {
      const url = new URL(`${WICA}/oauth/authorize`)
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: COMMAND_LINE_CLIENT,
        redirect_uri: to,
        code_challenge: await pkceChallenge(verifier),
        code_challenge_method: 'S256',
      }).toString()
      expect((await browser.fetch(new Request(url))).status).toBe(status)
    }
  })

  test('is never the identity of an application that registers under its name', async () => {
    const { fetch } = await setup()
    const { body } = await register(fetch, {
      client_id: COMMAND_LINE_CLIENT,
      client_name: 'Wica command line',
      redirect_uris: ['http://127.0.0.1/callback'],
      token_endpoint_auth_method: 'none',
    })
    expect(body.client_id).not.toBe(COMMAND_LINE_CLIENT)
  })

  test('is never the name of an application either, however it writes it', async () => {
    const { fetch } = await setup()
    const named = async (client_name: string) =>
      (
        await register(fetch, {
          client_name,
          redirect_uris: ['http://127.0.0.1/callback'],
          token_endpoint_auth_method: 'none',
        })
      ).body.client_name
    for (const name of [
      'Wica command line',
      'WICA',
      'W\u200bica',
      'Ｗｉｃａ editor',
      'the “Wíca” app',
    ])
      expect([name, await named(name)]).toEqual([name, 'Unnamed application'])
    for (const name of ['Zapier', 'Wicapedia']) expect(await named(name)).toBe(name)
  })
})

describe('OAuth server', () => {
  test('publishes its metadata', async () => {
    const { fetch } = await setup()
    const metadata = (await (
      await fetch(new Request(`${WICA}/.well-known/oauth-authorization-server`))
    ).json()) as Record<string, unknown>
    expect(metadata.issuer).toBe(WICA)
    expect(metadata.code_challenge_methods_supported).toEqual(['S256'])
    expect(metadata.registration_endpoint).toBe(`${WICA}/oauth/register`)
    const resource = (await (
      await fetch(new Request(`${WICA}/.well-known/oauth-protected-resource`))
    ).json()) as Record<string, unknown>
    expect(resource.authorization_servers).toEqual([WICA])
  })

  test('a public client gets tokens with PKCE on any loopback port, and they act for the person', async () => {
    const { fetch, browser, personId } = await setup()
    const client = await register(fetch, {
      client_name: 'Editor',
      redirect_uris: ['http://127.0.0.1/callback'],
      token_endpoint_auth_method: 'none',
    })
    expect(client.status).toBe(201)
    expect(client.body.client_secret).toBeUndefined()
    const clientId = String(client.body.client_id)
    const back = await authorize(browser, clientId, 'http://127.0.0.1:53682/callback')
    expect(back.origin).toBe('http://127.0.0.1:53682')
    expect(back.searchParams.get('state')).toBe('st')
    expect(back.searchParams.get('iss')).toBe(WICA)
    const code = back.searchParams.get('code') ?? ''

    const wrongVerifier = await token(fetch, {
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: 'http://127.0.0.1:53682/callback',
      code_verifier: `${verifier}x`,
    })
    expect(wrongVerifier.status).toBe(400)

    // The failed attempt used the code: the flow starts again.
    const again = await authorize(browser, clientId, 'http://127.0.0.1:53682/callback')
    const issued = await token(fetch, {
      grant_type: 'authorization_code',
      code: again.searchParams.get('code') ?? '',
      client_id: clientId,
      redirect_uri: 'http://127.0.0.1:53682/callback',
      code_verifier: verifier,
    })
    expect(issued.status).toBe(200)
    const tokens = (await issued.json()) as {
      access_token: string
      refresh_token: string
      scope: string
    }
    expect(tokens.scope).toBe('wica')
    const session = await fetch(
      new Request(`${WICA}/auth/session`, {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      }),
    )
    expect(((await session.json()) as { principal: unknown }).principal).toEqual({
      kind: 'person',
      personId,
      credential: 'oauth',
      rights: ['wica'],
    })
  })

  test('rotates refresh tokens and revokes the family when one is reused', async () => {
    const { fetch, browser } = await setup()
    const clientId = String(
      (
        await register(fetch, {
          client_name: 'Editor',
          redirect_uris: ['http://127.0.0.1/cb'],
          token_endpoint_auth_method: 'none',
        })
      ).body.client_id,
    )
    const back = await authorize(browser, clientId, 'http://127.0.0.1/cb')
    const first = (await (
      await token(fetch, {
        grant_type: 'authorization_code',
        code: back.searchParams.get('code') ?? '',
        client_id: clientId,
        code_verifier: verifier,
      })
    ).json()) as { access_token: string; refresh_token: string }
    const second = await token(fetch, {
      grant_type: 'refresh_token',
      refresh_token: first.refresh_token,
      client_id: clientId,
    })
    expect(second.status).toBe(200)
    const rotated = (await second.json()) as { access_token: string; refresh_token: string }
    const reused = await token(fetch, {
      grant_type: 'refresh_token',
      refresh_token: first.refresh_token,
      client_id: clientId,
    })
    expect(reused.status).toBe(400)
    const after = await fetch(
      new Request(`${WICA}/auth/session`, {
        headers: { authorization: `Bearer ${rotated.access_token}` },
      }),
    )
    expect(after.status).toBe(401)
  })

  test('a confidential client proves itself with its secret, and revocation ends its tokens', async () => {
    const { fetch, browser } = await setup()
    const { body } = await register(fetch, {
      client_name: 'Editor',
      redirect_uris: ['https://app.example/cb'],
    })
    const clientId = String(body.client_id)
    const secret = String(body.client_secret)
    const back = await authorize(browser, clientId, 'https://app.example/cb')
    const form = {
      grant_type: 'authorization_code',
      code: back.searchParams.get('code') ?? '',
      client_id: clientId,
      code_verifier: verifier,
    }
    expect((await token(fetch, { ...form, client_secret: 'wrong' })).status).toBe(401)
    const issued = await fetch(
      new Request(`${WICA}/oauth/token`, {
        method: 'POST',
        headers: { authorization: `Basic ${btoa(`${clientId}:${secret}`)}` },
        body: new URLSearchParams(form),
      }),
    )
    expect(issued.status).toBe(200)
    const { access_token } = (await issued.json()) as { access_token: string }
    await fetch(
      new Request(`${WICA}/oauth/revoke`, {
        method: 'POST',
        body: new URLSearchParams({ token: access_token }),
      }),
    )
    const after = await fetch(
      new Request(`${WICA}/auth/session`, { headers: { authorization: `Bearer ${access_token}` } }),
    )
    expect(after.status).toBe(401)
  })

  test('a person who declines sends the client access_denied', async () => {
    const { fetch, browser } = await setup()
    const clientId = String(
      (
        await register(fetch, {
          client_name: 'Editor',
          redirect_uris: ['http://127.0.0.1/cb'],
          token_endpoint_auth_method: 'none',
        })
      ).body.client_id,
    )
    const back = await authorize(browser, clientId, 'http://127.0.0.1/cb', false)
    expect(back.searchParams.get('error')).toBe('access_denied')
    expect(back.searchParams.get('code')).toBeNull()
  })

  test('refuses an unregistered redirect without redirecting to it, and asks for PKCE', async () => {
    const { fetch } = await setup()
    const clientId = String(
      (
        await register(fetch, {
          redirect_uris: ['https://app.example/cb'],
          token_endpoint_auth_method: 'none',
        })
      ).body.client_id,
    )
    const evil = await fetch(
      new Request(
        `${WICA}/oauth/authorize?response_type=code&client_id=${clientId}&redirect_uri=https://evil.example/cb&code_challenge=x&code_challenge_method=S256`,
      ),
    )
    expect(evil.status).toBe(400)
    const plain = await fetch(
      new Request(
        `${WICA}/oauth/authorize?response_type=code&client_id=${clientId}&redirect_uri=https://app.example/cb&code_challenge=x&code_challenge_method=plain`,
      ),
    )
    expect(new URL(plain.headers.get('location') ?? '').searchParams.get('error')).toBe(
      'invalid_request',
    )
  })

  test('a page of Wica itself is a redirect, even over plain HTTP; another site over HTTP is not', async () => {
    const { fetch } = await setup()
    // A server reached without TLS, as on a private network, at its own origin.
    const at = (request: Request) =>
      fetch(new Request(request.url.replace(WICA, 'http://wica.test'), request))
    const own = await register(at, {
      client_name: 'Wica command line',
      redirect_uris: ['http://wica.test/sign-in/code'],
      token_endpoint_auth_method: 'none',
    })
    expect(own.status).toBe(201)
    const elsewhere = await register(at, {
      client_name: 'Somewhere',
      redirect_uris: ['http://elsewhere.test/sign-in/code'],
      token_endpoint_auth_method: 'none',
    })
    expect(elsewhere).toEqual({ status: 400, body: { error: 'invalid_redirect_uri' } })
  })

  test('with the interface at another address, its pages are the pages of Wica a client names', async () => {
    // An interface reached without TLS, as on a private network, apart from the server.
    const { fetch } = await testWica([trustingMethod()], undefined, {
      interfaceAddress: 'http://wica.lan/space',
    })
    const named = async (uri: string) =>
      (
        await register(fetch, {
          client_name: 'Wica command line',
          redirect_uris: [uri],
          token_endpoint_auth_method: 'none',
        })
      ).status
    expect(await named('http://wica.lan/space/sign-in/code')).toBe(201)
    // Outside the interface's path, and on the server's own origin, no page shows the code.
    expect(await named('http://wica.lan/sign-in/code')).toBe(400)
    expect(await named('http://wica.lan/spaces/sign-in/code')).toBe(400)
    expect(await named('http://wica.test/sign-in/code')).toBe(400)
  })

  test('the consent needs the person’s browser', async () => {
    const { fetch } = await setup()
    expect((await fetch(new Request(`${WICA}/oauth/requests/any`))).status).toBe(401)
  })
})

describe('redirect URIs', () => {
  test('a client registers HTTPS, loopback HTTP, or its own scheme', () => {
    expect(acceptableRedirect('https://app.example/cb')).toBe(true)
    expect(acceptableRedirect('http://127.0.0.1/cb')).toBe(true)
    expect(acceptableRedirect('http://[::1]:8080/cb')).toBe(true)
    expect(acceptableRedirect('com.example.app:/cb')).toBe(true)
    expect(acceptableRedirect('http://app.example/cb')).toBe(false)
    expect(acceptableRedirect('javascript:alert(1)')).toBe(false)
    expect(acceptableRedirect('https://app.example/cb#x')).toBe(false)
  })

  test('only loopback ignores the port', () => {
    expect(redirectMatches('http://127.0.0.1:9000/cb', ['http://127.0.0.1/cb'])).toBe(true)
    expect(redirectMatches('http://127.0.0.1:9000/other', ['http://127.0.0.1/cb'])).toBe(false)
    expect(redirectMatches('https://app.example:8443/cb', ['https://app.example/cb'])).toBe(false)
  })
})
