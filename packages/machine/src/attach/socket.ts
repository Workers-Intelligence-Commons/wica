// Attaching tools to a machine that runs in another process, over a local socket beside the
// machine's state. The socket file can be reached only by the person, as the folder of the state.
// Each connection carries MCP: the attaching program is the server, the machine the client.

import { chmod, rm } from 'node:fs/promises'
import { connect, createServer, type Server as NetServer, type Socket } from 'node:net'
import { dirname, join } from 'node:path'
import {
  type JSONRPCMessage,
  ReadBuffer,
  serializeMessage,
  type Transport,
} from '@modelcontextprotocol/client'
import { fail, ok, type Result } from '../result.ts'
import type { AttachedTools, AttachFailure } from './attached.ts'

/** The socket where the machine whose state is at `statePath` takes tools while it runs. */
export const attachSocketPath = (statePath: string) => join(dirname(statePath), 'tools.sock')

/** MCP messages over a socket, one JSON object per line, for either end of the connection. */
export class SocketTransport implements Transport {
  readonly #socket: Socket
  readonly #buffer = new ReadBuffer()
  #closed = false
  onclose?: () => void
  onerror?: (error: Error) => void
  onmessage?: <T extends JSONRPCMessage>(message: T) => void

  constructor(socket: Socket) {
    this.#socket = socket
  }

  async start(): Promise<void> {
    this.#socket.on('data', (chunk: Buffer) => {
      this.#buffer.append(chunk)
      for (;;) {
        let message: JSONRPCMessage | null
        try {
          message = this.#buffer.readMessage()
        } catch (error) {
          this.onerror?.(error as Error)
          continue
        }
        if (message === null) break
        this.onmessage?.(message)
      }
    })
    this.#socket.on('error', (error) => this.onerror?.(error))
    this.#socket.on('close', () => this.#close())
  }

  #close() {
    if (this.#closed) return
    this.#closed = true
    this.#buffer.clear()
    this.onclose?.()
  }

  async send(message: JSONRPCMessage): Promise<void> {
    if (this.#closed) throw new Error('the socket is closed')
    await new Promise<void>((resolve, reject) =>
      this.#socket.write(serializeMessage(message), (error) => (error ? reject(error) : resolve())),
    )
  }

  async close(): Promise<void> {
    this.#socket.destroy()
    this.#close()
  }
}

export type ListenFailure =
  /** Another running machine already takes tools at this socket. */
  | { readonly _tag: 'AttachSocketInUse'; readonly path: string }
  | { readonly _tag: 'AttachSocketFailed'; readonly path: string; readonly cause: unknown }

const listen = (server: NetServer, path: string) =>
  new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(path, () => {
      server.off('error', reject)
      resolve()
    })
  })

/** Whether a process answers at the socket `path`. */
const answers = (path: string) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(path)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })

/**
 * Takes, at the socket `path`, the tools of the programs that connect to it, for as long as each
 * stays connected. A socket file that no process answers at was left by a machine that died, and is
 * replaced.
 */
export async function listenForTools(
  path: string,
  attached: AttachedTools,
): Promise<Result<{ readonly close: () => Promise<void> }, ListenFailure>> {
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    void attached.attach(new SocketTransport(socket)).then((done) => {
      if (!done.ok) socket.destroy()
    })
  })
  try {
    await listen(server, path)
  } catch (cause) {
    if ((cause as { code?: string }).code !== 'EADDRINUSE')
      return fail({ _tag: 'AttachSocketFailed', path, cause })
    if (await answers(path)) return fail({ _tag: 'AttachSocketInUse', path })
    try {
      await rm(path, { force: true })
      await listen(server, path)
    } catch (again) {
      return fail({ _tag: 'AttachSocketFailed', path, cause: again })
    }
  }
  await chmod(path, 0o600).catch(() => undefined)
  return ok({
    close: async () => {
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await rm(path, { force: true })
    },
  })
}

/**
 * Connects to the socket of a running machine. The caller connects its MCP server to the
 * transport; the machine then adds the server's tools until the connection closes.
 */
export async function connectToMachine(path: string): Promise<Result<Transport, AttachFailure>> {
  const socket = connect(path)
  const opened = await new Promise<Error | null>((resolve) => {
    socket.once('connect', () => resolve(null))
    socket.once('error', (error) => resolve(error))
  })
  if (opened !== null) return fail({ _tag: 'AttachFailed', message: opened.message })
  return ok(new SocketTransport(socket))
}
