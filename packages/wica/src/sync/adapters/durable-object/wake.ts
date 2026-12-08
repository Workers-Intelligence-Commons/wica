import { fail, ok } from '../../../result.ts'
import type { Wake, WakeEvent } from '../../port.ts'

/**
 * The Durable Object that holds the sockets of each stream, as the composition root reaches it
 * through its namespace, for example `ns.get(ns.idFromName(stream))`.
 */
export interface StreamObjects {
  get(stream: string): { fetch(request: Request): Promise<Response> }
}

const wakeUrl = 'https://sync.invalid/wake'

/**
 * Wakes the listeners of a stream on Cloudflare, where a stream's sockets live in its Durable
 * Object: `notify` sends the event to that object, which hands it to `local` through
 * `receiveWake`. `listen` registers on `local`, so it serves only inside the stream's own object.
 */
export function durableObjectWake(objects: StreamObjects, local: Wake): Wake {
  return {
    async notify(stream, event) {
      try {
        const response = await objects.get(stream).fetch(
          new Request(wakeUrl, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ stream, event }),
          }),
        )
        if (!response.ok) throw new Error(`the stream's object answered ${response.status}`)
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'WakeUnavailable', cause })
      }
    },
    listen: (stream, listener) => local.listen(stream, listener),
  }
}

/** Handles, inside a stream's Durable Object, a request `durableObjectWake` sent. */
export async function receiveWake(request: Request, local: Wake): Promise<Response> {
  let body: { stream?: unknown; event?: { kind?: unknown } }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return new Response(null, { status: 400 })
  }
  if (typeof body.stream !== 'string' || typeof body.event?.kind !== 'string')
    return new Response(null, { status: 400 })
  await local.notify(body.stream, body.event as WakeEvent)
  return new Response(null, { status: 204 })
}
