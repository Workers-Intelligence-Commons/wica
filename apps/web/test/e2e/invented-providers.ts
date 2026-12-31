// Providers of models that are all invented, for what is spent (ADR 0088, 0089): any key is good, each
// reply says how many tokens it took, and nothing leaves the computer. A message that asks for
// something long is written slowly, so that there is time to end what pays for it. The crab with no
// name speaks as in `newcomer-model.ts`.

import type { AssistantPart, ModelRequest } from '@workers-intelligence-commons/harness'
import { newcomerStep } from './newcomer-model.ts'

const encoder = new TextEncoder()

/** What a reply took, from the characters read and written, as a provider counts about four for one. */
const tokensOf = (text: string) => Math.max(1, Math.ceil(text.length / 4))

type InputItem = {
  readonly type?: string
  readonly role?: string
  readonly content?: string | readonly { readonly text?: string }[]
  readonly call_id?: string
  readonly name?: string
  readonly arguments?: string
  readonly output?: unknown
}

/** The view of a request as `newcomerStep` reads it, from the body of the Responses API. */
function viewOf(items: readonly InputItem[]): ModelRequest['view'] {
  return items.flatMap((item): object[] => {
    if (item.type === 'function_call')
      return [
        {
          kind: 'tool_call',
          callId: item.call_id,
          tool: item.name,
          input: JSON.parse(item.arguments ?? '{}'),
        },
      ]
    if (item.type === 'function_call_output')
      return [{ kind: 'tool_result', callId: item.call_id, output: item.output }]
    if (item.role !== 'user') return []
    const text =
      typeof item.content === 'string'
        ? item.content
        : (item.content ?? []).map((part) => part.text ?? '').join('')
    return [{ kind: 'message', parts: [{ type: 'text', text }] }]
  }) as never
}

const LONG = Array.from(
  { length: 60 },
  (_, i) => `Voici la phrase ${i + 1} d’une longue réponse, écrite sans se presser.`,
).join(' ')

const REPLY =
  'J’ai bien lu ton message. Cette réponse est écrite d’avance : aucun modèle n’est appelé ici, et l’argent est inventé.'

function answers(body: { readonly instructions?: string; readonly input?: readonly InputItem[] }): {
  readonly parts: readonly AssistantPart[]
  readonly slow: boolean
} {
  const view = viewOf(body.input ?? [])
  const born = newcomerStep({ instructions: body.instructions ?? '', view } as never)
  if (born !== null) return { parts: born, slow: false }
  const last = view.findLast(({ kind }) => kind === 'message') as
    | { readonly parts: readonly { readonly text: string }[] }
    | undefined
  const said = last?.parts[0]?.text ?? ''
  const slow = /\b(longue|long)\b/iu.test(said.split('\n').at(-1) ?? '')
  return { parts: [{ type: 'text', text: slow ? LONG : REPLY }], slow }
}

/** A streamed reply of the Responses API, which ends with what it took. */
function reply(body: Record<string, unknown>, delayMs: number, signal: AbortSignal): Response {
  const { parts, slow } = answers(body)
  const output = parts.map((part) =>
    part.type === 'text'
      ? { type: 'message', content: [{ type: 'output_text', text: part.text }] }
      : part.type === 'tool_call'
        ? {
            type: 'function_call',
            id: `fc_${crypto.randomUUID().slice(0, 8)}`,
            call_id: crypto.randomUUID(),
            name: part.tool,
            arguments: JSON.stringify(part.input),
          }
        : { type: 'message', content: [] },
  )
  const words = parts.flatMap((part) => (part.type === 'text' ? part.text.split(/(?<=\s)/u) : []))
  const written = JSON.stringify(output)
  return new Response(
    new ReadableStream({
      async start(controller) {
        const send = (event: object) =>
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        for (const delta of words) {
          if (signal.aborted) return controller.error(signal.reason)
          send({ type: 'response.output_text.delta', delta })
          // oxlint-disable-next-line no-await-in-loop -- Written word after word.
          await Bun.sleep(slow ? 60 : delayMs)
        }
        send({
          type: 'response.completed',
          response: {
            output,
            usage: {
              input_tokens: tokensOf(JSON.stringify(body)),
              output_tokens: tokensOf(written),
            },
          },
        })
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

/** The models each provider says it has. */
const MODELS: Readonly<Record<string, readonly object[]>> = {
  'openrouter.ai': [
    {
      id: 'mistralai/mistral-5-nano',
      name: 'Mistral 5 Nano',
      context_length: 128_000,
      pricing: { prompt: '0.00000005', completion: '0.0000002' },
    },
    { id: 'invented/no-price', name: 'Modèle sans prix', context_length: 128_000 },
  ],
}

export function inventedProviders(delayMs = 15) {
  let asked = 0
  const answer = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init)
    const { hostname, pathname } = new URL(request.url)
    if (request.method === 'POST' && pathname.endsWith('/responses')) {
      asked++
      return reply((await request.json()) as Record<string, unknown>, delayMs, request.signal)
    }
    if (pathname.endsWith('/models'))
      return Response.json({ data: MODELS[hostname] ?? [{ id: 'gpt-6.1-terra' }] })
    // What OpenRouter tells an ordinary key.
    if (pathname === '/api/v1/key')
      return Response.json({ data: { label: 'invented', limit_remaining: 12.4 } })
    if (pathname === '/api/v1/credits')
      return Response.json({ data: { total_credits: 60, total_usage: 41.1 } })
    if (pathname.endsWith('/usage')) return Response.json({})
    return new Response(null, { status: 404 })
  }
  return {
    fetch: answer as typeof fetch,
    /** How many replies were asked for. */
    asked: () => asked,
  }
}
