import { fail, ok } from '../../../result.ts'
import type { Bytes, ObjectStore, StorageUnavailable } from '../../port.ts'

/** What the store needs of a Worker's R2 binding. */
export type R2Binding = {
  put(key: string, body: Bytes): Promise<unknown>
  get(key: string): Promise<{ readonly body: Bytes } | null>
  delete(key: string): Promise<void>
}

type FixedLength = new (size: number) => {
  readonly readable: Bytes
  readonly writable: WritableStream
}

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

/** Files in a Cloudflare R2 bucket, through the binding of the Worker that runs Wica. */
export function r2Objects(bucket: R2Binding): ObjectStore {
  return {
    async put(key, body, size) {
      // R2 takes a stream only when the runtime knows its length.
      const { FixedLengthStream } = globalThis as unknown as { FixedLengthStream: FixedLength }
      const { readable, writable } = new FixedLengthStream(size)
      // A put that fails stops reading, so the bytes stop too.
      const stopped = new AbortController()
      const [sent, kept] = await Promise.allSettled([
        body.pipeTo(writable, { signal: stopped.signal }),
        bucket.put(key, readable).catch((cause: unknown) => {
          stopped.abort(cause)
          throw cause
        }),
      ])
      if (kept.status === 'rejected') return unavailable(kept.reason)
      return sent.status === 'rejected' ? unavailable(sent.reason) : ok(undefined)
    },
    async get(key) {
      try {
        return ok((await bucket.get(key))?.body ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async remove(key) {
      try {
        await bucket.delete(key)
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
