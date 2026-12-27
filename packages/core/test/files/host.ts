// An object store of another runtime, reached over HTTP: Node or workerd runs the adapter behind
// `objectHost`, and the conformance suite, which runs on Bun, calls it through `hosted`.

import type { Bytes, ObjectStore } from '../../src/files/port.ts'
import { fail, ok } from '../../src/result.ts'

export const objectHost =
  (objects: ObjectStore) =>
  async (request: Request): Promise<Response> => {
    const key = new URL(request.url).pathname.slice(1)
    if (request.method === 'GET') {
      const found = await objects.get(key)
      if (!found.ok) return new Response(String(found.failure.cause), { status: 503 })
      return new Response(found.value, { status: found.value === null ? 404 : 200 })
    }
    const done =
      request.method === 'PUT'
        ? await objects.put(
            key,
            (request.body ?? new Blob([]).stream()) as Bytes,
            Number(request.headers.get('x-size')),
          )
        : await objects.remove(key)
    return new Response(done.ok ? null : String(done.failure.cause), {
      status: done.ok ? 204 : 503,
    })
  }

export function hosted(send: (path: string, init: RequestInit) => Promise<Response>): ObjectStore {
  const asked = async (key: string, init: RequestInit) => {
    try {
      const response = await send(`/${key}`, init)
      if (response.ok || response.status === 404) return ok(response)
      return fail({ _tag: 'StorageUnavailable', cause: await response.text() } as const)
    } catch (cause) {
      return fail({ _tag: 'StorageUnavailable', cause } as const)
    }
  }
  return {
    async put(key, body, size) {
      const init = { method: 'PUT', body, duplex: 'half', headers: { 'x-size': String(size) } }
      const answered = await asked(key, init as RequestInit)
      return answered.ok ? ok(undefined) : answered
    },
    async get(key) {
      const answered = await asked(key, { method: 'GET' })
      if (!answered.ok) return answered
      const { status, body } = answered.value
      return ok(status === 404 ? null : ((body ?? new Blob([]).stream()) as Bytes))
    },
    async remove(key) {
      const answered = await asked(key, { method: 'DELETE' })
      return answered.ok ? ok(undefined) : answered
    },
  }
}
