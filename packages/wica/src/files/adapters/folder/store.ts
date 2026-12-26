import { fail, ok } from '../../../result.ts'
import type { Bytes, ObjectStore, StorageUnavailable } from '../../port.ts'

type OpenFile = {
  read(
    into: Uint8Array,
    offset: number,
    length: number,
    position: null,
  ): Promise<{ readonly bytesRead: number }>
  write(
    bytes: Uint8Array,
    offset: number,
    length: number,
  ): Promise<{ readonly bytesWritten: number }>
  sync(): Promise<void>
  close(): Promise<void>
}

/** What the store needs of `node:fs/promises`, which the server that keeps files in a folder gives. */
export type FileSystem = {
  mkdir(path: string, options: { recursive: true; mode: number }): Promise<unknown>
  open(path: string, flags: string, mode?: number): Promise<OpenFile>
  stat(path: string): Promise<unknown>
  rename(from: string, to: string): Promise<void>
  rm(path: string, options: { recursive: true; force: true }): Promise<void>
}

const CHUNK = 65_536

const missing = (cause: unknown) => (cause as { code?: unknown } | null)?.code === 'ENOENT'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

/**
 * The bytes of a file, which opens at the first read, since a file that nobody reads would stay
 * open, and closes at the end, at a failure or when nobody reads on.
 */
function reading(open: () => Promise<OpenFile>): Bytes {
  let file: OpenFile | null = null
  return new ReadableStream(
    {
      async pull(controller) {
        file ??= await open()
        const chunk = new Uint8Array(CHUNK)
        try {
          const { bytesRead } = await file.read(chunk, 0, CHUNK, null)
          if (bytesRead > 0) return controller.enqueue(chunk.subarray(0, bytesRead))
        } catch (cause) {
          await file.close().catch(() => undefined)
          throw cause
        }
        await file.close()
        controller.close()
      },
      cancel: () => file?.close(),
    },
    { highWaterMark: 0 },
  )
}

/**
 * Files in a folder of the computer. Each object has a folder of its own, where its bytes take
 * their name only once they are all written, so a program that stops half-way leaves no object that
 * looks whole, and removing the object removes what it left.
 */
export function folderObjects(options: {
  readonly folder: string
  readonly fs: FileSystem
}): ObjectStore {
  const { folder, fs } = options
  const at = (key: string) => {
    if (!/^[\w-]+$/u.test(key)) throw new Error(`${key} is no key of a file`)
    return `${folder}/${key}`
  }
  /** Makes the names in `path` outlast a power cut, where the system syncs folders. */
  const settled = async (path: string) => {
    const opened = await fs.open(path, 'r').catch(() => null)
    await opened?.sync().catch(() => undefined)
    await opened?.close()
  }
  return {
    async put(key, body) {
      const own = at(key)
      const part = `${own}/${crypto.randomUUID()}.part`
      try {
        await fs.mkdir(own, { recursive: true, mode: 0o700 })
        const file = await fs.open(part, 'wx', 0o600)
        try {
          for await (const chunk of body as unknown as AsyncIterable<Uint8Array>)
            for (let from = 0; from < chunk.length;)
              from += (await file.write(chunk, from, chunk.length - from)).bytesWritten
          await file.sync()
        } finally {
          await file.close()
        }
        await fs.rename(part, `${own}/whole`)
        await settled(own)
        await settled(folder)
        return ok(undefined)
      } catch (cause) {
        await body.cancel(cause).catch(() => undefined)
        await fs.rm(part, { recursive: true, force: true }).catch(() => undefined)
        return unavailable(cause)
      }
    },
    async get(key) {
      try {
        const whole = `${at(key)}/whole`
        await fs.stat(whole)
        return ok(reading(() => fs.open(whole, 'r')))
      } catch (cause) {
        return missing(cause) ? ok(null) : unavailable(cause)
      }
    },
    async remove(key) {
      try {
        await fs.rm(at(key), { recursive: true, force: true })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
