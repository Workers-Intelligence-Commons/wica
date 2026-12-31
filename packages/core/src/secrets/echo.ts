// What a server answers, without the credential Wica sent it (ADR 0013): some repeat the key they
// refuse in the text of their error, which would then reach an agent, a conversation or a log. It
// knows the credential by its exact value, as the one rule of `known.ts` does, and marks it the same.

import { formsOf, HIDDEN, Known } from './known.ts'

const MARK = new TextEncoder().encode(HIDDEN)
const CREDENTIAL = /auth|key|token|secret|password|credential|cookie/iu

const bytesOf = (text: string) => new TextEncoder().encode(text)

/** What a value of HTTP's basic authentication says, `name:password`; nothing when it is none. */
function basic(value: string): string[] {
  try {
    const pair = new TextDecoder().decode(
      Uint8Array.from(atob(value), (it) => it.codePointAt(0) ?? 0),
    )
    return pair.includes(':') ? [pair, pair.slice(pair.indexOf(':') + 1)] : []
  } catch {
    return []
  }
}

/** The credentials the headers of a request carry. */
const credentialsOf = (headers: Headers): string[] =>
  [...headers].flatMap(([name, value]) => {
    if (!CREDENTIAL.test(name)) return []
    if (/cookie/iu.test(name))
      return value.split(';').map((pair) => pair.slice(pair.indexOf('=') + 1).trim())
    const [, scheme, given = value] = /^(bearer|basic|token)\s+(.*)$/iu.exec(value) ?? []
    return [given, ...(scheme?.toLowerCase() === 'basic' ? basic(given) : [])]
  })

/** Where `part` starts in `bytes` at `from` or after; `-1` when it does not. */
function indexOf(bytes: Uint8Array, part: Uint8Array, from: number): number {
  for (let at = from; at + part.length <= bytes.length; at++)
    if (part.every((byte, i) => bytes[at + i] === byte)) return at
  return -1
}

/** How many of the last bytes may begin `part`, whose rest comes next. */
function begun(bytes: Uint8Array, part: Uint8Array): number {
  for (let length = Math.min(part.length - 1, bytes.length); length > 0; length--)
    if (bytes.subarray(bytes.length - length).every((byte, i) => byte === part[i])) return length
  return 0
}

/** Passes bytes on without any of `parts`, holding back only an end that may begin one. */
function without(parts: readonly Uint8Array[]): TransformStream<Uint8Array, Uint8Array> {
  let held = new Uint8Array()
  /** The first of `parts` in `bytes` from `from`, the longest when several start there. */
  const next = (bytes: Uint8Array, from: number) =>
    parts
      .map((part) => ({ at: indexOf(bytes, part, from), length: part.length }))
      .filter(({ at }) => at >= 0)
      .toSorted((a, b) => a.at - b.at || b.length - a.length)[0]
  return new TransformStream({
    transform(chunk, controller) {
      const bytes = new Uint8Array(held.length + chunk.length)
      bytes.set(held)
      bytes.set(chunk, held.length)
      let from = 0
      for (let found = next(bytes, 0); found; found = next(bytes, from)) {
        if (found.at > from) controller.enqueue(bytes.slice(from, found.at))
        controller.enqueue(MARK)
        from = found.at + found.length
      }
      const rest = bytes.subarray(from)
      const end = rest.length - Math.max(...parts.map((part) => begun(rest, part)))
      if (end > 0) controller.enqueue(rest.slice(0, end))
      held = rest.slice(end)
    },
    flush(controller) {
      if (held.length > 0) controller.enqueue(held)
    },
  })
}

/** `response` with the mark of what Wica hides wherever its body or a header of it repeats one of `secrets`. */
export function echoless(response: Response, secrets: readonly string[]): Response {
  const forms = formsOf(secrets)
  if (forms.length === 0) return response
  const known = Known.of(secrets)
  const headers = new Headers(
    [...response.headers].map(([name, value]) => [name, known.text(value)] as [string, string]),
  )
  // The body is read already decoded, and may change its length.
  headers.delete('content-encoding')
  headers.delete('content-length')
  const { status, statusText, url } = response
  const body = response.body?.pipeThrough(without(forms.map(bytesOf))) ?? null
  return Object.defineProperty(new Response(body, { status, statusText, headers }), 'url', {
    value: url,
  })
}

const isPlain = (value: object) =>
  [Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)

/**
 * `value`, thrown by a `fetch`, without what `known` hides, in what caused it too: itself when it
 * holds nothing of it, otherwise a copy that still says what went wrong. Some runtimes repeat a header
 * they refuse. A thing that cannot be looked through, such as a request, is left out.
 */
function thrownWithout(value: unknown, known: Known, depth = 0): unknown {
  if (typeof value === 'string') return known.text(value)
  if (typeof value !== 'object' || value === null) return value
  if (depth > 8) return undefined
  const clean = (it: unknown) => thrownWithout(it, known, depth + 1)
  if (Array.isArray(value)) {
    const all = value.map(clean)
    return all.every((it, i) => it === value[i]) ? value : all
  }
  if (!(value instanceof Error)) {
    if (!isPlain(value)) return undefined
    const fields = Object.entries(value).map(([name, it]) => [known.text(name), clean(it)] as const)
    return Object.entries(value).every(([, it], i) => fields[i]?.[1] === it)
      ? value
      : Object.fromEntries(fields)
  }
  const names = [...new Set([...Object.getOwnPropertyNames(value), 'message', 'stack', 'cause'])]
  const read = (name: string) => (value as unknown as Record<string, unknown>)[name]
  const fields = names.map((name) => [name, clean(read(name))] as const)
  if (fields.every(([name, it]) => it === read(name))) return value
  const copy = new Error()
  // A DOMException reads its name and message from inside itself, which no copy has.
  if (!(value instanceof DOMException)) Object.setPrototypeOf(copy, Object.getPrototypeOf(value))
  for (const [name, it] of [...fields, ['name', value.name] as const])
    if (it !== undefined)
      Object.defineProperty(copy, name, { value: it, configurable: true, writable: true })
  return copy
}

/**
 * `send`, whose answers and errors never repeat the credentials in the headers of the request.
 */
export const withoutEcho = (send: typeof fetch): typeof fetch =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(input instanceof Request ? input.headers : undefined)
    for (const [name, value] of new Headers(init?.headers)) headers.set(name, value)
    const secrets = credentialsOf(headers)
    try {
      return echoless(await send(input, init), secrets)
    } catch (error) {
      throw thrownWithout(error, Known.of(secrets))
    }
  }) as typeof fetch
