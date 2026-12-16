// The machine links on Cloudflare, in Miniflare, for the links' conformance suite (ADR 0043):
// `durableObjectLinks` in the test process reaches each machine's Durable Object, which runs
// Wica's handling of the object in workerd, and the suite's fake machine reaches its object over
// a WebSocket, as a machine's socket arrives there.

import { fileURLToPath } from 'node:url'
import {
  decodeForwardMessage,
  encodeForwardMessage,
  ForwardResponder,
} from '@workers-intelligence-commons/wica-machine/protocol'
import { Miniflare } from 'miniflare'
import { durableObjectLinks } from '../../src/machines/adapters/durable-object/links.ts'
import type { FakeMachine, LinksWorld } from '../../src/machines/conformance.ts'
import { fail } from '../../src/result.ts'
import { stopWithRun } from '../miniflare.ts'
import { type Control, CONTROL, FORWARD, framed, unframed } from './relay.ts'

const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url))

type Namespace = Awaited<ReturnType<Miniflare['getDurableObjectNamespace']>>
type Stub = ReturnType<Namespace['get']>

let started: Promise<Namespace> | undefined

/** Miniflare, once for the whole run, with the object bundled from its source. */
async function start(): Promise<Namespace> {
  const built = await Bun.build({
    entrypoints: [folder('./machines.ts')],
    target: 'browser',
    format: 'esm',
    conditions: ['workerd', 'worker', 'browser'],
  })
  if (!built.success) throw new AggregateError(built.logs, 'the Durable Object did not build')
  const [output] = built.outputs
  if (!output) throw new Error('the Durable Object built to nothing')
  const miniflare = stopWithRun(
    new Miniflare({
      workers: [
        {
          config: {
            name: 'machines',
            compatibilityDate: '2026-01-01',
            // As Wica deploys: a request's signal fires when its caller goes (ADR 0043).
            compatibilityFlags: ['nodejs_compat', 'enable_request_signal'],
            manifest: {
              mainModule: 'machines.js',
              modules: { 'machines.js': { type: 'esm', contents: await output.text() } },
            },
            exports: { MachineObject: { type: 'durable-object', storage: 'sqlite' } },
            env: {
              MACHINES: { type: 'durable-object', worker: 'machines', exportName: 'MachineObject' },
            },
          },
        },
      ],
    }),
  )
  return miniflare.getDurableObjectNamespace('MACHINES')
}

type MiniflareSocket = {
  accept(): void
  send(data: Uint8Array): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  addEventListener(type: 'close', listener: () => void): void
}

/** A world of new objects: each machine's object is named after the world too. */
export async function openDurableLinks(): Promise<LinksWorld> {
  const namespace = await (started ??= start())
  const world = crypto.randomUUID()
  const stub = (machineId: string): Stub =>
    namespace.get(namespace.idFromName(`${world}/${machineId}`))
  const sockets = new Map<
    FakeMachine,
    { socket: MiniflareSocket; responder: ForwardResponder; end: () => void }
  >()

  const links = durableObjectLinks({
    get: (machineId) => ({
      fetch: (request) =>
        stub(machineId).fetch(request.url, {
          method: request.method,
          headers: [...request.headers],
          body: request.body,
          duplex: 'half',
          signal: request.signal,
        } as never) as unknown as Promise<Response>,
    }),
  })

  return {
    links,
    sockets: true,
    // Bun's fetch reads some 5 MB of a response ahead of its reader (measured with Bun 1.4.5),
    // and the proxy between it and workerd holds more.
    readAhead: 16 * 1024 * 1024,
    async connect(machine) {
      const response = await stub(machine.id).fetch(
        `https://machines.invalid/connect?machine=${encodeURIComponent(machine.id)}`,
        { headers: { upgrade: 'websocket' } },
      )
      const socket = (response as unknown as { webSocket: MiniflareSocket | null }).webSocket
      if (socket === null) throw new Error(`the object answered ${response.status}`)
      socket.accept()
      let open = true
      const end = () => {
        if (!open) return
        open = false
        responder.lost()
        socket.close(1000, 'closed')
      }
      const send = (control: Control) => {
        if (open) socket.send(framed(CONTROL, control))
      }
      const running = new Map<number, AbortController>()
      const responder = new ForwardResponder(
        (message) => {
          if (open) socket.send(framed(FORWARD, encodeForwardMessage(message)))
        },
        async (request, signal) => {
          const answer = await machine.forward(request, signal)
          if (answer.ok || answer.failure._tag !== 'ConnectionLost') return answer as never
          return fail({ _tag: 'Failed', message: 'the fake machine lost the request' })
        },
      )
      sockets.set(machine, { socket, responder, end })
      await new Promise<void>((attached) => {
        socket.addEventListener('message', (event) => {
          const message = unframed(event.data)
          if (message === null) return
          if (message.kind === FORWARD) {
            const forwarded = decodeForwardMessage(message.bytes)
            if (forwarded) responder.receive(forwarded)
            return
          }
          const control = message.control
          switch (control.k) {
            case 'attached':
              return attached()
            case 'call': {
              const controller = new AbortController()
              running.set(control.id, controller)
              machine.run(control.tool, control.input, controller.signal).then(
                (result) => send({ k: 'result', id: control.id, result }),
                (error: Error) => send({ k: 'lost', id: control.id, message: error.message }),
              )
              return
            }
            case 'abort':
              return running.get(control.id)?.abort()
            case 'push':
              return void machine.pushes.push(control.servers)
            case 'close':
              machine.closed = true
              return end()
            default:
              return
          }
        })
        socket.addEventListener('close', () => {
          open = false
          responder.lost()
        })
      })
    },
    drop(machine) {
      machine.drop()
      sockets.get(machine)?.end()
    },
    async close() {
      for (const { end } of sockets.values()) end()
    },
  }
}
