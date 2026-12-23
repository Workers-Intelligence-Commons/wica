// HTTP requests a machine forwards for Wica (ADR 0047), as messages any ordered link carries: the
// machine's WebSocket, or the notifications between Wica's processes. A message carries the
// meaning of a request, never its bytes on the network: its method, target, headers and body,
// then the response's head, body and end. Each body flows under credits its reader grants, so
// requests forwarded at the same time never wait for one another, and a reader that stops reading
// holds only the bytes it granted. Web-standard APIs only: Wica runs this code on Workers.

import { fail, ok, type Result } from '../result.ts'

/** Headers in order, a name repeated as often as it came, such as `set-cookie`. */
export type HeaderList = readonly (readonly [string, string])[]

/** What fetch does with a redirection: follow it, hand it back, or fail. */
export type RedirectMode = 'follow' | 'manual' | 'error'

export type ForwardHead = {
  readonly method: string
  readonly url: string
  readonly headers: HeaderList
  readonly redirect: RedirectMode
}

export type ForwardRequest = ForwardHead & { readonly body: ReadableStream<Uint8Array> | null }

export type ForwardResponseHead = {
  readonly status: number
  readonly statusText: string
  readonly headers: HeaderList
}

export type ForwardResponse = ForwardResponseHead & { readonly body: ReadableStream<Uint8Array> }

/** Why the machine did not forward a request, or stopped forwarding it. */
export type ForwardRefusal =
  /** The machine's settings or its person refused it; `reason` is the machine's tag for why. */
  | { readonly _tag: 'Refused'; readonly reason: string; readonly message: string }
  /** The machine could not reach the destination, or the exchange with it broke. */
  | { readonly _tag: 'Failed'; readonly message: string }

export type ForwardFailure =
  | ForwardRefusal
  /** The link dropped, or the requester aborted, while the request ran. */
  | { readonly _tag: 'ConnectionLost'; readonly cause: unknown }

/** Errors a forwarded response's body once the response head arrived. */
export class ForwardBodyError extends Error {
  override name = 'ForwardBodyError'
  readonly failure: ForwardFailure
  constructor(failure: ForwardFailure) {
    super(
      failure._tag === 'ConnectionLost'
        ? 'the link dropped while the body crossed it'
        : failure.message,
    )
    this.failure = failure
  }
}

export type ForwardMessage =
  /** Opens request `id`; the responder may send `window` bytes of response body at once. */
  | {
      readonly k: 'request'
      readonly id: number
      readonly head: ForwardHead
      readonly body: boolean
      readonly window: number
    }
  | { readonly k: 'body'; readonly id: number; readonly chunk: Uint8Array }
  | { readonly k: 'body-end'; readonly id: number }
  | { readonly k: 'response'; readonly id: number; readonly head: ForwardResponseHead }
  | { readonly k: 'chunk'; readonly id: number; readonly chunk: Uint8Array }
  | { readonly k: 'end'; readonly id: number }
  | { readonly k: 'failed'; readonly id: number; readonly failure: ForwardRefusal }
  | { readonly k: 'cancel'; readonly id: number }
  /** The reader of a body lets its sender send `bytes` more. */
  | { readonly k: 'credit'; readonly id: number; readonly bytes: number }

/** Sends a message on the link; resolves once the link took it, so senders follow its pace. */
export type SendMessage = (message: ForwardMessage) => Promise<void> | void

/** What the responder does with a request: on a machine, check it and send it. */
export type ForwardHandler = (
  request: ForwardRequest,
  signal: AbortSignal,
) => Promise<Result<ForwardResponse, ForwardRefusal>>

export type ForwardOptions = {
  /** The bytes of body a reader lets its sender send ahead; 256 KiB by default. */
  readonly window?: number
  /** The largest chunk one message carries; 64 KiB by default. */
  readonly maxChunk?: number
}

const DEFAULT_WINDOW = 256 * 1024
const DEFAULT_MAX_CHUNK = 64 * 1024

/**
 * A body as its reader receives it. It grants its window when first read, then grants again
 * what the reader consumed once that reaches half the window. A sender that sends beyond what
 * was granted breaks the body.
 */
class Inbound {
  readonly stream: ReadableStream<Uint8Array>
  readonly #queue: Uint8Array[] = []
  #allowance: number
  #owed = 0
  #ended = false
  #error: unknown = null
  #closed = false
  #wake: (() => void) | null = null

  constructor(
    window: number,
    granted: boolean,
    grant: (bytes: number) => void,
    cancelled: () => void,
  ) {
    this.#allowance = granted ? window : 0
    this.stream = new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          if (this.#allowance === 0 && !granted) {
            granted = true
            this.#allowance = window
            grant(window)
          }
          while (this.#queue.length === 0 && !this.#ended && this.#error === null) {
            await new Promise<void>((resolve) => {
              this.#wake = resolve
            })
          }
          const chunk = this.#queue.shift()
          if (chunk !== undefined) {
            controller.enqueue(chunk)
            this.#owed += chunk.length
            if (this.#owed >= window / 2 && !this.#ended) {
              this.#allowance += this.#owed
              grant(this.#owed)
              this.#owed = 0
            }
          } else if (this.#error !== null) controller.error(this.#error)
          else controller.close()
        },
        cancel: () => {
          this.#closed = true
          cancelled()
        },
      },
      { highWaterMark: 0 },
    )
  }

  #woken() {
    const wake = this.#wake
    this.#wake = null
    wake?.()
  }

  push(chunk: Uint8Array) {
    if (this.#closed || this.#ended || this.#error !== null) return
    this.#allowance -= chunk.length
    if (this.#allowance < 0) return this.fail(new Error('the sender sent more than it was granted'))
    this.#queue.push(chunk)
    this.#woken()
  }

  end() {
    this.#ended = true
    this.#woken()
  }

  fail(error: unknown) {
    if (this.#ended) return
    this.#error = error
    this.#queue.length = 0
    this.#woken()
  }
}

/** The credit a body's sender holds. */
class Outbound {
  #credit = 0
  #stopped = false
  #wake: (() => void) | null = null

  add(bytes: number) {
    this.#credit += bytes
    const wake = this.#wake
    this.#wake = null
    wake?.()
  }

  stop() {
    this.#stopped = true
    this.add(0)
  }

  /** Up to `max` bytes of credit, once there is some; `null` once stopped. */
  async take(max: number): Promise<number | null> {
    while (this.#credit === 0 && !this.#stopped) {
      await new Promise<void>((resolve) => {
        this.#wake = resolve
      })
    }
    if (this.#stopped) return null
    const taken = Math.min(this.#credit, max)
    this.#credit -= taken
    return taken
  }
}

/**
 * Sends `body` as chunks under `credit`, then calls `end`. `false` when the credit stopped
 * first; throws when reading the body fails.
 */
async function pump(
  body: ReadableStream<Uint8Array>,
  credit: Outbound,
  maxChunk: number,
  chunk: (bytes: Uint8Array) => Promise<void> | void,
  end: () => Promise<void> | void,
): Promise<boolean> {
  const reader = body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        await end()
        return true
      }
      let at = 0
      while (at < value.length) {
        // Only what this piece needs: credit taken and not spent would be lost to the request.
        const taken = await credit.take(Math.min(maxChunk, value.length - at))
        if (taken === null) {
          await reader.cancel().catch(() => undefined)
          return false
        }
        await chunk(value.subarray(at, at + taken))
        at += taken
      }
    }
  } finally {
    reader.releaseLock()
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

type Pending = {
  readonly credit: Outbound
  inbound: Inbound | null
  settle: ((result: Result<ForwardResponse, ForwardFailure>) => void) | null
  finish: (failure: ForwardFailure | null) => void
}

/** Wica's end: sends requests and turns the messages that come back into responses. */
export class ForwardRequester {
  readonly #send: SendMessage
  readonly #window: number
  readonly #maxChunk: number
  readonly #pending = new Map<number, Pending>()
  #next = 1
  #lost: unknown = null

  constructor(send: SendMessage, options: ForwardOptions = {}) {
    this.#send = send
    this.#window = options.window ?? DEFAULT_WINDOW
    this.#maxChunk = options.maxChunk ?? DEFAULT_MAX_CHUNK
  }

  #sendQuietly(message: ForwardMessage) {
    void Promise.resolve()
      .then(() => this.#send(message))
      .catch(() => undefined)
  }

  forward(
    request: ForwardRequest,
    signal?: AbortSignal,
  ): Promise<Result<ForwardResponse, ForwardFailure>> {
    if (this.#lost !== null)
      return Promise.resolve(fail({ _tag: 'ConnectionLost', cause: this.#lost }))
    if (signal?.aborted)
      return Promise.resolve(fail({ _tag: 'ConnectionLost', cause: signal.reason }))
    const id = this.#next++
    return new Promise((resolve) => {
      const pending: Pending = {
        credit: new Outbound(),
        inbound: null,
        settle: resolve,
        finish: (failure) => {
          if (this.#pending.get(id) !== pending) return
          this.#pending.delete(id)
          signal?.removeEventListener('abort', abort)
          pending.credit.stop()
          if (failure === null) return
          if (pending.settle) {
            pending.settle(fail(failure))
            pending.settle = null
          } else pending.inbound?.fail(new ForwardBodyError(failure))
        },
      }
      const abort = () => {
        this.#sendQuietly({ k: 'cancel', id })
        pending.finish({ _tag: 'ConnectionLost', cause: signal?.reason })
      }
      this.#pending.set(id, pending)
      signal?.addEventListener('abort', abort, { once: true })
      const { body, ...head } = request
      void (async () => {
        try {
          await this.#send({ k: 'request', id, head, body: body !== null, window: this.#window })
        } catch (cause) {
          return pending.finish({ _tag: 'ConnectionLost', cause })
        }
        if (body === null) return
        try {
          await pump(
            body,
            pending.credit,
            this.#maxChunk,
            (chunk) => this.#send({ k: 'body', id, chunk }),
            () => this.#send({ k: 'body-end', id }),
          )
        } catch (cause) {
          // The request's own body broke, as a stream given to fetch can.
          this.#sendQuietly({ k: 'cancel', id })
          pending.finish({
            _tag: 'Failed',
            message: `the request body failed: ${messageOf(cause)}`,
          })
        }
      })()
    })
  }

  receive(message: ForwardMessage): void {
    const pending = this.#pending.get(message.id)
    if (pending === undefined) return
    switch (message.k) {
      case 'credit':
        return pending.credit.add(message.bytes)
      case 'response': {
        if (pending.settle === null) return
        const inbound = new Inbound(
          this.#window,
          true,
          (bytes) => this.#sendQuietly({ k: 'credit', id: message.id, bytes }),
          () => {
            this.#sendQuietly({ k: 'cancel', id: message.id })
            pending.finish(null)
          },
        )
        pending.inbound = inbound
        pending.settle(ok({ ...message.head, body: inbound.stream }))
        pending.settle = null
        return
      }
      case 'chunk':
        return pending.inbound?.push(message.chunk)
      case 'end':
        pending.inbound?.end()
        return pending.finish(null)
      case 'failed':
        return pending.finish(message.failure)
      default:
        return
    }
  }

  /** The link dropped: every request still running fails, and so does every later one. */
  lost(cause: unknown): void {
    this.#lost = cause ?? new Error('the link closed')
    for (const pending of this.#pending.values())
      pending.finish({ _tag: 'ConnectionLost', cause: this.#lost })
  }
}

type Running = {
  readonly controller: AbortController
  readonly credit: Outbound
  readonly inbound: Inbound | null
}

/** The machine's end: hands each request to `handler` and sends its response back. */
export class ForwardResponder {
  readonly #send: SendMessage
  readonly #handler: ForwardHandler
  readonly #window: number
  readonly #maxChunk: number
  readonly #running = new Map<number, Running>()

  constructor(send: SendMessage, handler: ForwardHandler, options: ForwardOptions = {}) {
    this.#send = send
    this.#handler = handler
    this.#window = options.window ?? DEFAULT_WINDOW
    this.#maxChunk = options.maxChunk ?? DEFAULT_MAX_CHUNK
  }

  #sendQuietly(message: ForwardMessage) {
    void Promise.resolve()
      .then(() => this.#send(message))
      .catch(() => undefined)
  }

  #stop(id: number) {
    const running = this.#running.get(id)
    if (running === undefined) return
    this.#running.delete(id)
    running.credit.stop()
    running.controller.abort(new Error('the request was cancelled'))
    running.inbound?.fail(new Error('the request was cancelled'))
  }

  receive(message: ForwardMessage): void {
    switch (message.k) {
      case 'request':
        return this.#start(message)
      case 'body':
        return this.#running.get(message.id)?.inbound?.push(message.chunk)
      case 'body-end':
        return this.#running.get(message.id)?.inbound?.end()
      case 'credit':
        return this.#running.get(message.id)?.credit.add(message.bytes)
      case 'cancel':
        return this.#stop(message.id)
      default:
        return
    }
  }

  #start(message: Extract<ForwardMessage, { k: 'request' }>) {
    const { id } = message
    if (this.#running.has(id)) return
    const inbound = message.body
      ? new Inbound(
          this.#window,
          false,
          (bytes) => this.#sendQuietly({ k: 'credit', id, bytes }),
          () => undefined,
        )
      : null
    const running: Running = { controller: new AbortController(), credit: new Outbound(), inbound }
    running.credit.add(message.window)
    this.#running.set(id, running)
    const live = () => this.#running.get(id) === running
    void (async () => {
      try {
        const answer = await this.#handler(
          { ...message.head, body: inbound?.stream ?? null },
          running.controller.signal,
        )
        if (!live()) {
          if (answer.ok) await answer.value.body.cancel().catch(() => undefined)
          return
        }
        if (!answer.ok) return void (await this.#send({ k: 'failed', id, failure: answer.failure }))
        const { body, ...head } = answer.value
        await this.#send({ k: 'response', id, head })
        await pump(
          body,
          running.credit,
          this.#maxChunk,
          (chunk) => this.#send({ k: 'chunk', id, chunk }),
          () => this.#send({ k: 'end', id }),
        )
      } catch (cause) {
        if (live())
          this.#sendQuietly({
            k: 'failed',
            id,
            failure: { _tag: 'Failed', message: messageOf(cause) },
          })
      } finally {
        if (live()) {
          this.#running.delete(id)
          running.credit.stop()
        }
      }
    })()
  }

  /**
   * The link dropped: every request still running stops. `told`, when the requester may still hear
   * it, is the failure each of its requests ends with.
   */
  lost(told?: ForwardRefusal): void {
    for (const id of [...this.#running.keys()]) {
      this.#stop(id)
      if (told !== undefined) this.#sendQuietly({ k: 'failed', id, failure: told })
    }
  }
}
