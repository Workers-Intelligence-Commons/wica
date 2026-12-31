// The providers' network for tests: a `fetch` that answers each request by its method and address
// with what a test gives, and records what it was sent. The requests the multi-provider adapter
// and Wica's sign-ins build, and the answers they read, are the real ones; only the network is
// not. The streams follow the formats the providers document, as the SDK's own fixtures do.

export type Sent = {
  readonly method: string
  readonly url: URL
  readonly headers: Headers
  readonly body: string
}

export type Route = (sent: Sent) => Response | Promise<Response>

/** A fetch that answers `METHOD origin+path` with its route, and records every request. */
export function fakeNet(routes: Record<string, Route>) {
  const sent: Sent[] = []
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const call: Sent = {
      method: request.method,
      url,
      headers: request.headers,
      body: request.method === 'GET' ? '' : await request.text(),
    }
    sent.push(call)
    const route = routes[`${request.method} ${url.origin}${url.pathname}`]
    if (!route) throw new TypeError(`fetch failed: nothing answers ${request.method} ${url.href}`)
    return route(call)
  }) as typeof globalThis.fetch
  const to = (method: string, address: string) =>
    sent.filter((s) => s.method === method && `${s.url.origin}${s.url.pathname}` === address)
  return { fetch, sent, to, routes }
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const sse = (events: unknown[], named = false) =>
  new Response(
    events
      .map(
        (e) =>
          `${named ? `event: ${(e as { type: string }).type}\n` : ''}data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`,
      )
      .join(''),
    { headers: { 'content-type': 'text/event-stream' } },
  )

/** An answer of the Responses API that says `text`, having read and written `usage` tokens. */
export const responsesText = (text: string, usage = { input_tokens: 3, output_tokens: 2 }) =>
  sse([
    { type: 'response.output_text.delta', delta: text },
    {
      type: 'response.completed',
      response: {
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
        usage,
      },
    },
  ])

/** An answer of Chat Completions that says `text`. */
export const chatText = (text: string) =>
  sse([
    { choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    { choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } },
    '[DONE]',
  ])

/** An answer of Anthropic's Messages API that says `text`. */
export const messagesText = (text: string) =>
  sse(
    [
      {
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          content: [],
          model: 'claude',
          stop_reason: null,
          usage: { input_tokens: 3, output_tokens: 1 },
        },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ],
    true,
  )

/** A key the fake providers take, and its bearer header. */
export const bearer = (sent: Sent) => sent.headers.get('authorization')

/** Answers with `answer` when the bearer token is one of `keys`, 401 otherwise. */
export const withKeys =
  (keys: readonly string[], answer: Route): Route =>
  (sent) =>
    keys.some((k) => bearer(sent) === `Bearer ${k}`)
      ? answer(sent)
      : json({ error: { message: 'Incorrect API key provided.' } }, 401)

/**
 * OpenAI behind a fake network, whose Responses API says "From the provider." and records the
 * bearer of each call in `keys`: the provider the tests of an agent's calls name.
 */
export function recordingOpenAi(options: { readonly inputTokens?: number } = {}) {
  const keys: (string | null)[] = []
  const net = fakeNet({
    'POST https://api.openai.com/v1/responses': (sent) => {
      keys.push(bearer(sent)?.replace(/^Bearer /, '') ?? null)
      return responsesText('From the provider.', {
        input_tokens: options.inputTokens ?? 3,
        output_tokens: 2,
      })
    },
    'GET https://api.openai.com/v1/models': () => json({ data: [{ id: 'gpt-6.1-terra' }] }),
  })
  return {
    ...net,
    keys,
    name: 'openai/gpt-6.1-terra',
    secretName: 'model:openai',
  }
}
