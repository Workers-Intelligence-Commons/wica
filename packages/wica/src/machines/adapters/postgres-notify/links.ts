// The machine links of a server that runs as several processes sharing one Postgres, such as Compose.
// A machine's socket lands in one process; the others reach it through `LISTEN/NOTIFY` on one
// channel. Each process says which machines it holds, and a call goes to the process that holds
// the machine, which answers when the call starts and when it ends.

import { fail, ok, type Result } from '../../../result.ts'
import type {
  LinkFailure,
  LinkHost,
  LinkUnavailable,
  LocalServerConfig,
  MachineLinks,
  ToolResult,
} from '../../port.ts'
import { inProcessLinks } from '../in-process/links.ts'

/**
 * The two operations of a Postgres client this adapter uses; postgres.js and PGlite each give
 * them under other names, and the composition root adapts them.
 */
export interface PostgresNotifications {
  /** Runs `LISTEN channel` and calls `onPayload` with each payload, until the returned function. */
  listen(channel: string, onPayload: (payload: string) => void): Promise<() => Promise<void>>
  /** Runs `pg_notify(channel, payload)`. */
  notify(channel: string, payload: string): Promise<void>
}

export type PostgresLinksOptions = {
  readonly channel?: string
  /** How often a process says which machines it holds; three silent periods mean it is gone. */
  readonly presenceMs?: number
  /** How long a call waits for the holding process to say the call started. */
  readonly ackMs?: number
}

type Message =
  | { readonly k: 'hello'; readonly from: string }
  | { readonly k: 'here'; readonly from: string; readonly machines: readonly string[] }
  | { readonly k: 'gone'; readonly from: string; readonly machine: string }
  | {
      readonly k: 'call'
      readonly from: string
      readonly to: string
      readonly id: string
      readonly machine: string
      readonly tool: string
      readonly input: Record<string, unknown>
    }
  | { readonly k: 'cancel'; readonly to: string; readonly id: string }
  | { readonly k: 'started'; readonly to: string; readonly id: string }
  | { readonly k: 'offline'; readonly to: string; readonly id: string }
  | { readonly k: 'result'; readonly to: string; readonly id: string; readonly result: ToolResult }
  | { readonly k: 'lost'; readonly to: string; readonly id: string; readonly cause: string }
  | {
      readonly k: 'push'
      readonly machine: string
      readonly servers: readonly LocalServerConfig[]
    }
  | { readonly k: 'disconnect'; readonly machine: string }

/** A piece of a message too large for one notification. */
type Part = {
  readonly k: 'part'
  readonly m: string
  readonly i: number
  readonly n: number
  readonly d: string
}

/** Postgres refuses a NOTIFY payload of 8000 bytes or more; a part's envelope fits in the rest. */
const maxPayloadBytes = 7999
const partBytes = 5000

const toBase64 = (bytes: Uint8Array) => {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

/** What a call to another process is waiting for. */
type Outgoing = {
  readonly holder: string
  started: boolean
  readonly settle: (answer: 'started' | 'offline' | Result<ToolResult, LinkFailure>) => void
}

export async function postgresLinks(
  pg: PostgresNotifications,
  options: PostgresLinksOptions = {},
): Promise<
  Result<{ links: MachineLinks & LinkHost; close: () => Promise<void> }, LinkUnavailable>
> {
  const channel = options.channel ?? 'wica_machines'
  const presenceMs = options.presenceMs ?? 10_000
  const ackMs = options.ackMs ?? 5_000
  const self = crypto.randomUUID()
  const local = inProcessLinks()
  /** Which process holds each machine, and until when that holds without news. */
  const presence = new Map<string, { holder: string; until: number }>()
  /** Until when each other process is alive without news. */
  const alive = new Map<string, number>()
  const outgoing = new Map<string, Outgoing>()
  const running = new Map<string, AbortController>()
  const parts = new Map<string, Map<number, string>>()
  /** Woken when a process says it holds a machine. */
  const arrivals = new Set<() => void>()

  // Notifications are sent one after another, so they arrive in the order they were sent.
  let sending: Promise<unknown> = Promise.resolve()
  const notify = (payload: string) => {
    const sent = sending.then(() => pg.notify(channel, payload))
    sending = sent.catch(() => undefined)
    return sent
  }
  const send = async (message: Message) => {
    const text = JSON.stringify(message)
    const bytes = new TextEncoder().encode(text)
    if (bytes.length <= maxPayloadBytes) return notify(text)
    const m = crypto.randomUUID()
    const n = Math.ceil(bytes.length / partBytes)
    let last: Promise<void> = Promise.resolve()
    for (let i = 0; i < n; i++) {
      const d = toBase64(bytes.subarray(i * partBytes, (i + 1) * partBytes))
      last = notify(JSON.stringify({ k: 'part', m, i, n, d } satisfies Part))
    }
    return last
  }
  const sendQuietly = (message: Message) => void send(message).catch(() => undefined)

  const announce = () => {
    const machines = local.machineIds()
    if (machines.length > 0 || running.size > 0) sendQuietly({ k: 'here', from: self, machines })
  }

  const heard = (from: string) => alive.set(from, Date.now() + 3 * presenceMs)

  const handle = (message: Message) => {
    switch (message.k) {
      case 'hello':
        if (message.from !== self) announce()
        return
      case 'here':
        if (message.from === self) return
        heard(message.from)
        for (const machine of message.machines)
          presence.set(machine, { holder: message.from, until: Date.now() + 3 * presenceMs })
        for (const wake of arrivals) wake()
        return
      case 'gone':
        if (message.from !== self && presence.get(message.machine)?.holder === message.from)
          presence.delete(message.machine)
        return
      case 'call': {
        if (message.to !== self) return
        const connection = local.connection(message.machine)
        if (!connection) return sendQuietly({ k: 'offline', to: message.from, id: message.id })
        const controller = new AbortController()
        running.set(message.id, controller)
        void (async () => {
          await send({ k: 'started', to: message.from, id: message.id }).catch(() => undefined)
          try {
            const result = await connection.call(message.tool, message.input, controller.signal)
            sendQuietly({ k: 'result', to: message.from, id: message.id, result })
          } catch (cause) {
            sendQuietly({ k: 'lost', to: message.from, id: message.id, cause: messageOf(cause) })
          } finally {
            running.delete(message.id)
          }
        })()
        return
      }
      case 'cancel':
        if (message.to === self) running.get(message.id)?.abort()
        return
      case 'push':
        void local.pushLocalServers(message.machine, message.servers)
        return
      case 'disconnect':
        void local.disconnect(message.machine)
        return
      default: {
        if (message.to !== self) return
        const waiting = outgoing.get(message.id)
        if (!waiting) return
        heard(waiting.holder)
        if (message.k === 'started') waiting.settle('started')
        else if (message.k === 'offline') waiting.settle('offline')
        else if (message.k === 'result') waiting.settle(ok(message.result))
        else waiting.settle(fail({ _tag: 'ConnectionLost', cause: new Error(message.cause) }))
      }
    }
  }

  const receive = (payload: string) => {
    let message: Message | Part
    try {
      message = JSON.parse(payload) as Message | Part
    } catch {
      return
    }
    if (message.k !== 'part') return handle(message)
    const entry = parts.get(message.m) ?? new Map<number, string>()
    parts.set(message.m, entry)
    entry.set(message.i, message.d)
    if (entry.size < message.n) return
    parts.delete(message.m)
    const bytes = Array.from({ length: message.n }, (_, i) => fromBase64(entry.get(i) ?? ''))
    const joined = new Uint8Array(bytes.reduce((sum, b) => sum + b.length, 0))
    let at = 0
    for (const b of bytes) {
      joined.set(b, at)
      at += b.length
    }
    try {
      handle(JSON.parse(new TextDecoder().decode(joined)) as Message)
    } catch {
      // A message that does not parse is dropped, as a lost notification would be.
    }
  }

  let unlisten: () => Promise<void>
  try {
    unlisten = await pg.listen(channel, receive)
  } catch (cause) {
    return fail({ _tag: 'LinkUnavailable', cause })
  }

  const stopWatching = local.watch((change, machine) => {
    if (change === 'attached') announce()
    else sendQuietly({ k: 'gone', from: self, machine })
  })

  /** Forgets what nobody confirmed lately, and fails the calls of processes that went silent. */
  const sweep = () => {
    const now = Date.now()
    for (const [machine, held] of presence) if (held.until < now) presence.delete(machine)
    for (const [process, until] of alive) if (until < now) alive.delete(process)
    for (const [id, waiting] of outgoing) {
      if (waiting.started && !alive.has(waiting.holder)) {
        outgoing.delete(id)
        waiting.settle(
          fail({ _tag: 'ConnectionLost', cause: new Error('its process went silent') }),
        )
      }
    }
  }
  const timer = setInterval(() => {
    sweep()
    announce()
  }, presenceMs)

  /** The process holding `machine`, waiting for one until `deadline` when it is given. */
  const holderOf = async (
    machine: string,
    deadline: Date | null,
    signal?: AbortSignal,
  ): Promise<string | 'here' | null> => {
    for (;;) {
      if (local.connection(machine)) return 'here'
      const held = presence.get(machine)
      if (held && held.until >= Date.now()) return held.holder
      if (deadline === null || signal?.aborted || deadline.getTime() <= Date.now()) return null
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timeout)
          arrivals.delete(done)
          stopLocal()
          signal?.removeEventListener('abort', done)
          resolve()
        }
        const timeout = setTimeout(done, deadline.getTime() - Date.now())
        const stopLocal = local.watch((change) => change === 'attached' && done())
        arrivals.add(done)
        signal?.addEventListener('abort', done, { once: true })
      })
    }
  }

  /** Sends the call to `holder`: `null` when the holder did not take it, so nothing ran. */
  const callThrough = (
    holder: string,
    machine: string,
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result<ToolResult, LinkFailure> | null> =>
    new Promise((resolve) => {
      const id = crypto.randomUUID()
      const finish = (answer: Result<ToolResult, LinkFailure> | null) => {
        clearTimeout(ack)
        outgoing.delete(id)
        signal?.removeEventListener('abort', abort)
        resolve(answer)
      }
      const waiting: Outgoing = {
        holder,
        started: false,
        settle: (answer) => {
          if (answer === 'started') {
            waiting.started = true
            clearTimeout(ack)
          } else if (answer === 'offline') {
            if (presence.get(machine)?.holder === holder) presence.delete(machine)
            finish(null)
          } else finish(answer)
        },
      }
      const abort = () => {
        sendQuietly({ k: 'cancel', to: holder, id })
        finish(
          waiting.started
            ? fail({ _tag: 'ConnectionLost', cause: new Error('the call was aborted') })
            : fail({ _tag: 'DeadlineExceeded' }),
        )
      }
      // A holder that does not take the call in time is gone: nothing ran.
      const ack = setTimeout(() => {
        if (presence.get(machine)?.holder === holder) presence.delete(machine)
        sendQuietly({ k: 'cancel', to: holder, id })
        finish(null)
      }, ackMs)
      outgoing.set(id, waiting)
      signal?.addEventListener('abort', abort, { once: true })
      send({ k: 'call', from: self, to: holder, id, machine, tool, input }).catch((cause) =>
        finish(fail({ _tag: 'LinkUnavailable', cause })),
      )
    })

  const broadcast = async (message: Message): Promise<Result<void, LinkUnavailable>> => {
    try {
      await send(message)
      return ok(undefined)
    } catch (cause) {
      return fail({ _tag: 'LinkUnavailable', cause })
    }
  }

  const links: MachineLinks & LinkHost = {
    attach: (connection) => local.attach(connection),
    detach: (connection) => local.detach(connection),
    async online(machine) {
      const held = presence.get(machine)
      return ok(local.connection(machine) !== undefined || (!!held && held.until >= Date.now()))
    },
    async call(machine, call) {
      for (;;) {
        const holder = await holderOf(machine, call.wait, call.signal)
        if (holder === null)
          return fail(
            call.wait === null ? { _tag: 'MachineOffline' } : { _tag: 'DeadlineExceeded' },
          )
        if (holder === 'here') return local.call(machine, { ...call, wait: null })
        const answer = await callThrough(holder, machine, call.tool, call.input, call.signal)
        if (answer !== null) return answer
        if (call.wait === null) return fail({ _tag: 'MachineOffline' })
      }
    },
    async pushLocalServers(machine, servers) {
      if (local.connection(machine)) return local.pushLocalServers(machine, servers)
      return broadcast({ k: 'push', machine, servers })
    },
    async disconnect(machine) {
      if (local.connection(machine)) return local.disconnect(machine)
      return broadcast({ k: 'disconnect', machine })
    },
  }

  // The processes already running say which machines they hold.
  sendQuietly({ k: 'hello', from: self })

  return ok({
    links,
    close: async () => {
      clearInterval(timer)
      stopWatching()
      for (const waiting of outgoing.values())
        waiting.settle(fail({ _tag: 'ConnectionLost', cause: new Error('the links closed') }))
      await unlisten()
    },
  })
}
