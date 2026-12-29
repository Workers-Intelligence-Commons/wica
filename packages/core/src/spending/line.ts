// What went between Wica and a provider during one call (ADR 0088). A call that got no reply costs
// nothing only when the provider refused it, or never had it, and what a reply holds that nobody
// reads as text, such as a thought or the call of a tool, is only seen here, as it comes.

/** What the meter gives the model of one call, so that its request goes through it. */
export type Line = { readonly through: (send: typeof fetch) => typeof fetch }

export type HeardLine = Line & {
  /** Whether the request went through it, so that what follows is known. */
  readonly used: () => boolean
  /** Whether the provider may have had the request, and did not refuse it. */
  readonly taken: () => boolean
  /** Whether a reply began. */
  readonly answered: () => boolean
  /** Whether the reply holds more than the text that was read: how much is not known. */
  readonly hides: () => boolean
}

/** Errors of a connection that was never made, by the code each platform gives them. */
const NEVER_MADE =
  /^(?:ECONNREFUSED|ConnectionRefused|FailedToOpenSocket|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|UND_ERR_CONNECT_TIMEOUT|.*(?:CERT|SELF_SIGNED|ERR_TLS|UNABLE_TO).*)$/u
/** Why a machine that was to carry the request did not take it. */
const NOT_CARRIED: ReadonlySet<unknown> = new Set([
  'MachineOffline',
  'UnknownMachine',
  'ForwardingUnavailable',
  'SecretWithheld',
])

type Caused = { code?: unknown; cause?: unknown; failure?: { _tag?: unknown } }

/** Whether nothing was sent. */
export function neverSent(error: unknown): boolean {
  for (let at = error as Caused | null | undefined; typeof at === 'object' && at !== null;) {
    if (typeof at.code === 'string' && NEVER_MADE.test(at.code)) return true
    if (NOT_CARRIED.has(at.failure?._tag)) return true
    at = at.cause as Caused | null | undefined
  }
  return false
}

/** Said by what stands before a provider that did not answer in time: it may have worked all the same. */
const NO_ANSWER: ReadonlySet<number> = new Set([408, 502, 504, 520, 522, 524])

/** Whether a provider that answers with this status refused the call, which it then charges nothing for. */
export const refuses = (status: number): boolean => status >= 400 && !NO_ANSWER.has(status)

type Shape = Readonly<Record<string, unknown>>
const isShape = (value: unknown): value is Shape => typeof value === 'object' && value !== null
const listOf = (value: unknown): readonly Shape[] =>
  Array.isArray(value) ? value.filter(isShape) : []
const says = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== '' &&
  !(Array.isArray(value) && value.length === 0)

/** Whether an event of a reply, in the format of any provider, holds something else than text. */
export function holdsMore(event: unknown): boolean {
  if (!isShape(event)) return true
  const { type } = event
  if (typeof type === 'string') {
    if (/^response\.(?:reasoning|function_call|custom_tool|mcp_call)/u.test(type)) return true
    if (type === 'response.output_item.added' || type === 'response.output_item.done')
      return !isShape(event.item) || event.item.type !== 'message'
    if (type === 'content_block_start')
      return !isShape(event.content_block) || event.content_block.type !== 'text'
  }
  for (const { delta } of listOf(event.choices))
    if (
      isShape(delta) &&
      Object.entries(delta).some(
        ([name, value]) => name !== 'role' && name !== 'content' && says(value),
      )
    )
      return true
  for (const { content } of listOf(event.candidates))
    if (isShape(content))
      for (const part of listOf(content.parts))
        if (
          part.thought === true ||
          Object.keys(part).some((name) => !/^thought|^text$/u.test(name))
        )
          return true
  return isShape(event.usageMetadata) && Number(event.usageMetadata.thoughtsTokenCount ?? 0) > 0
}

export function openLine(): HeardLine {
  let used = false
  let taken = false
  let answered = false
  let hides = false
  let rest = ''
  /** Passes a reply on as it comes, and looks at each event of it. */
  const listening = () => {
    const decoder = new TextDecoder()
    return new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        controller.enqueue(chunk)
        if (hides) return
        const lines = (rest + decoder.decode(chunk, { stream: true })).split(/\r?\n/u)
        rest = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data:')) continue
          const data = line.slice('data:'.length).trim()
          if (data === '' || data === '[DONE]') continue
          try {
            if (holdsMore(JSON.parse(data))) hides = true
          } catch {
            hides = true
          }
        }
      },
    })
  }
  return {
    through(send) {
      used = true
      return (async (input: string | URL | Request, init?: RequestInit) => {
        // Until it is known otherwise: whoever stops now may stop a provider that works.
        taken = true
        let response: Response
        try {
          response = await send(input, init)
        } catch (error) {
          if (neverSent(error)) taken = false
          throw error
        }
        if (refuses(response.status)) taken = false
        if (!response.ok || response.body === null) return response
        answered = true
        const { status, statusText, headers } = response
        const body = response.body.pipeThrough(listening())
        return new Response(body, { status, statusText, headers })
      }) as typeof fetch
    },
    used: () => used,
    taken: () => taken,
    answered: () => answered,
    // An event cut in the middle may be of anything.
    hides: () => hides || rest.trim() !== '',
  }
}
