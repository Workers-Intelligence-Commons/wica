// Attaching tools to a machine that runs in another process, over a local socket beside the
// machine's state. The socket file can be reached only by the person, as the folder of the state:
// before it listens, the machine makes sure that folder is the person's and closed to others.
// Each connection carries MCP: the attaching program is the server, the machine the client.

import { chmod, lstat, rm } from 'node:fs/promises'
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
  /**
   * The folder of the socket, or a file already at the socket's path, could let another account
   * of this computer reach the machine or redirect it, so the machine does not listen.
   */
  | {
      readonly _tag: 'AttachPathUnsafe'
      readonly path: string
      readonly reason: 'symlink' | 'not-a-folder' | 'not-a-socket' | 'other-owner'
    }

export type ListenOptions = {
  /** Hears that the folder of the socket was open to others and is now closed to them. */
  readonly onFolderTightened?: (folder: string, previousMode: number) => void | Promise<void>
}

type Unsafe = Extract<ListenFailure, { _tag: 'AttachPathUnsafe' }>

/** The file at `path` without following a link, or `null` when there is none. */
const entry = (path: string) =>
  lstat(path).catch((error: { code?: string }) => {
    if (error.code === 'ENOENT') return null
    throw error
  })

/**
 * Makes sure only the person can reach the socket at `path`: its folder is theirs, no link, and
 * closed to others, and what is already at `path` is a socket of theirs. A folder of theirs that
 * others can enter is closed. Windows has no owner or mode bits to check here, so it is left as
 * it was.
 */
async function secure(path: string, options: ListenOptions): Promise<Unsafe | null> {
  const uid = process.getuid?.()
  if (process.platform === 'win32' || uid === undefined) return null
  const unsafe = (at: string, reason: Unsafe['reason']): Unsafe => ({
    _tag: 'AttachPathUnsafe',
    path: at,
    reason,
  })
  const folder = dirname(path)
  const info = await entry(folder)
  // A missing folder makes listening fail, as it did before.
  if (info !== null) {
    if (info.isSymbolicLink()) return unsafe(folder, 'symlink')
    if (!info.isDirectory()) return unsafe(folder, 'not-a-folder')
    if (info.uid !== uid) return unsafe(folder, 'other-owner')
    if ((info.mode & 0o077) !== 0) {
      await chmod(folder, 0o700)
      await options.onFolderTightened?.(folder, info.mode & 0o777)
    }
  }
  const existing = await entry(path)
  if (existing !== null) {
    if (existing.isSymbolicLink()) return unsafe(path, 'symlink')
    if (!existing.isSocket()) return unsafe(path, 'not-a-socket')
    if (existing.uid !== uid) return unsafe(path, 'other-owner')
  }
  return null
}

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
 * stays connected. A socket file of the person that no process answers at was left by a machine
 * that died, and is replaced; any other file at `path` is left alone and the machine does not
 * listen.
 */
export async function listenForTools(
  path: string,
  attached: AttachedTools,
  options: ListenOptions = {},
): Promise<Result<{ readonly close: () => Promise<void> }, ListenFailure>> {
  try {
    const unsafe = await secure(path, options)
    if (unsafe !== null) return fail(unsafe)
  } catch (cause) {
    return fail({ _tag: 'AttachSocketFailed', path, cause })
  }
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
