// A remote MCP server for the tests, with its own OAuth authorization server, both at
// `https://notes.test` and reached only through the `fetch` this fixture gives. It speaks the 2025
// Streamable HTTP transport: a session, a GET stream on which it sends notifications, and answers
// on a stream when a tool asks the person a question. Its authorization server registers clients,
// checks PKCE, and rotates refresh tokens, as the MCP specification asks.

export const ORIGIN = 'https://notes.test'
export const MCP_URL = `${ORIGIN}/mcp`

type Rpc = {
  jsonrpc: '2.0'
  id?: number | string
  method?: string
  params?: Record<string, unknown>
  result?: Record<string, unknown>
}

const TOOLS = [
  {
    name: 'search',
    description: 'Searches the notes.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'share',
    description: 'Shares a note with someone the person names.',
    inputSchema: { type: 'object' },
  },
]

const encoder = new TextEncoder()
const sse = (message: unknown) =>
  encoder.encode(`event: message\ndata: ${JSON.stringify(message)}\n\n`)

async function challengeOf(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier)))
  return btoa(String.fromCharCode(...digest))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(value, { status, headers })

export type FakeServerOptions = {
  /** How the server checks a request: OAuth tokens it issued, one key, or nothing. */
  readonly auth: 'oauth' | 'key' | 'none'
  readonly key?: string
  /** Where it answers; `ORIGIN` when absent, or a known service's own address. */
  readonly origin?: string
  /** Lifetime of the access tokens it issues, in seconds. */
  readonly expiresIn?: number
}

export function fakeConnectorServer(options: FakeServerOptions) {
  const origin = options.origin ?? ORIGIN
  let issued = 0
  const clients = new Map<string, { redirectUris: string[]; secret: boolean }>()
  const codes = new Map<string, { challenge: string; clientId: string; redirectUri: string }>()
  const accessTokens = new Set<string>()
  const refreshTokens = new Set<string>()
  /** The GET streams the clients opened, on which notifications go. */
  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>()
  /** A tool call waiting for the answer to the question it asked, by the question's id. */
  const asking = new Map<
    string,
    { stream: ReadableStreamDefaultController<Uint8Array>; callId: Rpc['id'] }
  >()
  const seen = {
    tokenRequests: [] as URLSearchParams[],
    authorizations: [] as string[],
    calls: [] as unknown[],
    /** The `authorization` header of each tool call, empty when it had none. */
    callCredentials: [] as string[],
  }
  /** Set to register clients with a secret, as a server that offers only confidential clients. */
  const settings = { confidential: false }

  const authorized = (request: Request) => {
    if (options.auth === 'none') return true
    const header = request.headers.get('authorization') ?? ''
    const given = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : ''
    return options.auth === 'key' ? given === options.key : accessTokens.has(given)
  }

  const issue = () => {
    issued++
    const access = `access-${issued}`
    const refresh = `refresh-${issued}`
    accessTokens.add(access)
    refreshTokens.add(refresh)
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: options.expiresIn ?? 3600,
    }
  }

  async function token(request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text())
    seen.tokenRequests.push(form)
    if (form.get('grant_type') === 'authorization_code') {
      const code = codes.get(form.get('code') ?? '')
      codes.delete(form.get('code') ?? '')
      if (
        !code ||
        code.clientId !== form.get('client_id') ||
        code.redirectUri !== form.get('redirect_uri') ||
        code.challenge !== (await challengeOf(form.get('code_verifier') ?? ''))
      )
        return json({ error: 'invalid_grant' }, 400)
      return json(issue())
    }
    if (form.get('grant_type') === 'refresh_token') {
      const refresh = form.get('refresh_token') ?? ''
      // A refresh token works once: the server rotates it, as many providers do.
      if (!refreshTokens.delete(refresh)) return json({ error: 'invalid_grant' }, 400)
      return json(issue())
    }
    return json({ error: 'unsupported_grant_type' }, 400)
  }

  async function mcp(request: Request): Promise<Response> {
    if (!authorized(request))
      return new Response(null, {
        status: 401,
        headers: {
          'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
        },
      })
    if (request.method === 'GET') {
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => void streams.add(controller),
        cancel: () => undefined,
      })
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    }
    if (request.method === 'DELETE') return new Response(null, { status: 200 })
    const rpc = (await request.json()) as Rpc
    if (rpc.method === undefined) {
      // The client's answer to a question: the call that asked it ends on its stream.
      const waiting = asking.get(String(rpc.id))
      if (waiting) {
        asking.delete(String(rpc.id))
        const content = (rpc.result?.['content'] ?? {}) as { name?: string }
        const text =
          rpc.result?.['action'] === 'accept' ? `shared with ${content.name}` : 'not shared'
        waiting.stream.enqueue(
          sse({
            jsonrpc: '2.0',
            id: waiting.callId,
            result: { content: [{ type: 'text', text }] },
          }),
        )
        waiting.stream.close()
      }
      return new Response(null, { status: 202 })
    }
    if (rpc.id === undefined) return new Response(null, { status: 202 })
    const reply = (result: unknown) =>
      json({ jsonrpc: '2.0', id: rpc.id, result }, 200, { 'mcp-session-id': 'session-1' })
    switch (rpc.method) {
      case 'initialize':
        return reply({
          protocolVersion: rpc.params?.['protocolVersion'],
          capabilities: { tools: {}, resources: { subscribe: true } },
          serverInfo: { name: 'notes', version: '1.0.0' },
        })
      case 'tools/list':
        return reply({ tools: TOOLS })
      case 'tools/call': {
        seen.calls.push(rpc.params)
        seen.callCredentials.push(request.headers.get('authorization') ?? '')
        if (rpc.params?.['name'] === 'share') {
          const questionId = `q${asking.size + 1}`
          const body = new ReadableStream<Uint8Array>({
            start: (controller) => {
              asking.set(questionId, { stream: controller, callId: rpc.id })
              controller.enqueue(
                sse({
                  jsonrpc: '2.0',
                  id: questionId,
                  method: 'elicitation/create',
                  params: {
                    mode: 'form',
                    message: 'Share with whom?',
                    requestedSchema: { type: 'object', properties: { name: { type: 'string' } } },
                  },
                }),
              )
            },
          })
          return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
        }
        const args = rpc.params?.['arguments'] as { query?: string } | undefined
        return reply({ content: [{ type: 'text', text: `found ${args?.query ?? ''}` }] })
      }
      default:
        return json({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'unknown' } })
    }
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    switch (url.pathname) {
      case '/.well-known/oauth-protected-resource/mcp':
      case '/.well-known/oauth-protected-resource':
        return json({ resource: `${origin}/mcp`, authorization_servers: [origin] })
      case '/.well-known/oauth-authorization-server':
        return json({
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
        })
      case '/register': {
        const metadata = (await request.json()) as { redirect_uris: string[] }
        const clientId = `client-${clients.size + 1}`
        clients.set(clientId, {
          redirectUris: metadata.redirect_uris,
          secret: settings.confidential,
        })
        return json(
          {
            ...metadata,
            client_id: clientId,
            ...(settings.confidential ? { client_secret: 'very-secret' } : {}),
          },
          201,
        )
      }
      case '/token':
        return token(request)
      case '/mcp':
        return mcp(request)
      default:
        return new Response(null, { status: 404 })
    }
  }

  return {
    seen,
    settings,
    /** The `fetch` that reaches this server, and refuses any other address. */
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init)
      if (new URL(request.url).origin !== origin) throw new TypeError('fetch failed')
      return handle(request)
    }) as typeof fetch,
    /**
     * The person signs in at the authorization address Wica gave, and approves: the address
     * the server sends them back to, with a code and the state.
     */
    async approve(authorizationUrl: string): Promise<string> {
      seen.authorizations.push(authorizationUrl)
      const url = new URL(authorizationUrl)
      const clientId = url.searchParams.get('client_id') ?? ''
      const redirectUri = url.searchParams.get('redirect_uri') ?? ''
      if (!clients.get(clientId)?.redirectUris.includes(redirectUri))
        throw new Error('the authorization server does not know this client or address')
      if (url.searchParams.get('code_challenge_method') !== 'S256')
        throw new Error('Wica did not use PKCE')
      const code = `code-${codes.size + 1}-${Math.random()}`
      codes.set(code, {
        challenge: url.searchParams.get('code_challenge') ?? '',
        clientId,
        redirectUri,
      })
      const back = new URL(redirectUri)
      back.searchParams.set('code', code)
      back.searchParams.set('state', url.searchParams.get('state') ?? '')
      back.searchParams.set('iss', origin)
      return back.href
    },
    /** Sends a notification on every stream a client opened; how many received it. */
    notify(method: string, params: Record<string, unknown>): number {
      let sent = 0
      for (const stream of streams) {
        try {
          stream.enqueue(sse({ jsonrpc: '2.0', method, params }))
          sent++
        } catch {
          streams.delete(stream)
        }
      }
      return sent
    },
    /** Drops every access token, as a server that revoked them would. */
    revokeAccess() {
      accessTokens.clear()
    },
    /** Forgets every refresh token too: only a new sign-in brings Wica back. */
    revokeAll() {
      accessTokens.clear()
      refreshTokens.clear()
    },
  }
}
