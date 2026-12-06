// The two ways a program hands its MCP server to a machine: in the process that runs the machine,
// or over the socket of a machine that runs in another process.

import { InMemoryTransport } from '@modelcontextprotocol/client'
import type { Server } from '@modelcontextprotocol/server'
import { fail, ok, type Result } from '../result.ts'
import type { AttachedTools, AttachFailure } from './attached.ts'
import { connectToMachine } from './socket.ts'

/**
 * Hands `server` to a machine, which offers its tools until `detach` runs, the server closes, or
 * the machine stops.
 */
export type AttachServer = (
  server: Server,
) => Promise<Result<{ readonly detach: () => Promise<void> }, AttachFailure>>

/** To the machine that runs in this process, such as `RunningMachine`. */
export const attachInProcess =
  (machine: Pick<AttachedTools, 'attach'>): AttachServer =>
  async (server) => {
    const [machineEnd, programEnd] = InMemoryTransport.createLinkedPair()
    await server.connect(programEnd)
    const attached = await machine.attach(machineEnd)
    if (!attached.ok) {
      await server.close()
      return attached
    }
    return ok({
      detach: async () => {
        await attached.value.detach()
        await server.close()
      },
    })
  }

/**
 * To the machine that listens at the socket `path`. The machine takes the tools once it has asked
 * the server for them, a moment after this resolves.
 */
export const attachOverSocket =
  (path: string): AttachServer =>
  async (server) => {
    const socket = await connectToMachine(path)
    if (!socket.ok) return socket
    try {
      await server.connect(socket.value)
    } catch (error) {
      await socket.value.close()
      return fail({
        _tag: 'AttachFailed',
        message: error instanceof Error ? error.message : String(error),
      })
    }
    return ok({ detach: () => server.close() })
  }
