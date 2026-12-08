// The machine links on Cloudflare, where each machine's socket lives in the machine's own Durable
// Object. The Worker routes a machine's connection to the object named by the machine's
// identifier, and any Worker or object reaches the machine through that object.

import { fail, ok, type Result } from '../../../result.ts'
import type { LinkFailure, MachineLinks, ToolResult } from '../../port.ts'
import type { InProcessLinks } from '../in-process/links.ts'

/**
 * The Durable Object of each machine, as the composition root reaches it through its namespace,
 * for example `ns.get(ns.idFromName(machineId))`.
 */
export interface MachineObjects {
  get(machineId: string): { fetch(request: Request): Promise<Response> }
}

const linkUrl = (op: string, machineId: string) =>
  `https://machines.invalid/link/${op}?machine=${encodeURIComponent(machineId)}`

const messageOf = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

/** One line of a call's answer: the object says when the call starts, then how it ended. */
type CallLine =
  | { readonly started: true }
  | { readonly result: ToolResult }
  | { readonly failure: LinkFailure }

/** Reads newline-separated JSON from `body`, one value at a time. */
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let end = buffer.indexOf('\n')
      while (end >= 0) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        if (line !== '') yield JSON.parse(line)
        end = buffer.indexOf('\n')
      }
    }
  } finally {
    reader.releaseLock()
  }
}

/** Reaches every machine through its Durable Object, from the Worker or any other object. */
export function durableObjectLinks(objects: MachineObjects): MachineLinks {
  const ask = async (
    op: string,
    machineId: string,
    body: unknown,
  ): Promise<Result<unknown, { _tag: 'LinkUnavailable'; cause: unknown }>> => {
    try {
      const response = await objects.get(machineId).fetch(
        new Request(linkUrl(op, machineId), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      )
      if (!response.ok) throw new Error(`the machine's object answered ${response.status}`)
      return ok(await response.json())
    } catch (cause) {
      return fail({ _tag: 'LinkUnavailable', cause })
    }
  }
  return {
    async online(machineId) {
      const answer = await ask('online', machineId, {})
      return answer.ok ? ok((answer.value as { online: boolean }).online === true) : answer
    },
    async call(machineId, call) {
      let started = false
      try {
        const response = await objects.get(machineId).fetch(
          new Request(linkUrl('call', machineId), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              tool: call.tool,
              input: call.input,
              wait: call.wait?.toISOString() ?? null,
            }),
            ...(call.signal ? { signal: call.signal } : {}),
          }),
        )
        if (!response.ok || response.body === null)
          throw new Error(`the machine's object answered ${response.status}`)
        for await (const line of lines(response.body)) {
          const answer = line as CallLine
          if ('started' in answer) started = true
          else if ('result' in answer) return ok(answer.result)
          else return fail(answer.failure)
        }
        throw new Error("the machine's object ended its answer early")
      } catch (cause) {
        if (started) return fail({ _tag: 'ConnectionLost', cause })
        if (call.signal?.aborted) return fail({ _tag: 'DeadlineExceeded' })
        return fail({ _tag: 'LinkUnavailable', cause })
      }
    },
    async pushLocalServers(machineId, servers) {
      const answer = await ask('local-servers', machineId, { servers })
      return answer.ok ? ok(undefined) : answer
    },
    async disconnect(machineId) {
      const answer = await ask('disconnect', machineId, {})
      return answer.ok ? ok(undefined) : answer
    },
  }
}

const json = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })

/** Whether `request` is one `durableObjectLinks` sent to a machine's object. */
export const isLinkRequest = (request: Request): boolean =>
  new URL(request.url).pathname.startsWith('/link/')

/**
 * Handles, inside a machine's Durable Object, a request `durableObjectLinks` sent. `local` holds
 * the socket of the object's machine, when it is connected.
 */
export async function receiveLinkRequest(
  request: Request,
  local: InProcessLinks,
): Promise<Response> {
  const url = new URL(request.url)
  const machineId = url.searchParams.get('machine')
  const op = url.pathname.slice('/link/'.length)
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return new Response(null, { status: 400 })
  }
  if (machineId === null || typeof body !== 'object' || body === null)
    return new Response(null, { status: 400 })
  if (op === 'online') {
    const online = await local.online(machineId)
    return json({ online: online.ok && online.value })
  }
  if (op === 'local-servers' && Array.isArray(body.servers)) {
    await local.pushLocalServers(machineId, body.servers as never)
    return json({})
  }
  if (op === 'disconnect') {
    await local.disconnect(machineId)
    return json({})
  }
  if (op !== 'call' || typeof body.tool !== 'string') return new Response(null, { status: 400 })
  const wait = typeof body.wait === 'string' ? new Date(body.wait) : null
  const input = (body.input ?? {}) as Record<string, unknown>
  const tool = body.tool
  const encoder = new TextEncoder()
  const stream = new TransformStream<Uint8Array, Uint8Array>()
  const writer = stream.writable.getWriter()
  const write = (line: CallLine) => writer.write(encoder.encode(`${JSON.stringify(line)}\n`))
  void (async () => {
    try {
      // The call waits here for the connection, so that the caller learns when it starts.
      const connection =
        wait === null
          ? local.connection(machineId)
          : await local.waitFor(machineId, wait, request.signal)
      if (!connection) {
        await write({
          failure: wait === null ? { _tag: 'MachineOffline' } : { _tag: 'DeadlineExceeded' },
        })
        return
      }
      await write({ started: true })
      try {
        await write({ result: await connection.call(tool, input, request.signal) })
      } catch (cause) {
        await write({ failure: { _tag: 'ConnectionLost', cause: messageOf(cause) } })
      }
    } finally {
      await writer.close().catch(() => undefined)
    }
  })()
  return new Response(stream.readable, { headers: { 'content-type': 'application/x-ndjson' } })
}
