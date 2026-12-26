import { fail, ok } from '../../../result.ts'
import type { Bytes, ObjectStore, StorageUnavailable } from '../../port.ts'
import { type S3Keys, signed } from './sign.ts'

export type S3Options = S3Keys & {
  /**
   * The address of the service. `{bucket}` in it stands for the bucket's name, for a service that
   * wants it in the host; without it, the name starts the path.
   */
  readonly endpoint: string
  readonly bucket: string
  readonly now?: () => Date
  /** How long the service may take to answer, once it has received the whole request. */
  readonly answerMs?: number
}

/** How long a file may take to be sent. */
const SEND_MS = 3_600_000

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

/** The code of an S3 error, which its XML body gives, such as `NoSuchKey`. */
async function codeOf(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  return /<Code>([\w.-]+)<\/Code>/u.exec(text)?.[1] ?? 'no code'
}

const refused = async (what: string, response: Response) =>
  unavailable(
    new Error(`the store answered ${response.status} (${await codeOf(response)}) to ${what}`),
  )

/** Files in a bucket of any service that speaks S3. */
export function s3Objects(options: S3Options): ObjectStore {
  const { endpoint, bucket } = options
  const now = options.now ?? (() => new Date())
  const base = endpoint.includes('{bucket}')
    ? endpoint.replace('{bucket}', bucket)
    : `${endpoint.replace(/\/+$/u, '')}/${bucket}`
  const answerMs = options.answerMs ?? 60_000

  async function ask(method: string, key: string, ms: number, init: RequestInit = {}) {
    const url = new URL(`${base.replace(/\/+$/u, '')}/${encodeURIComponent(key)}`)
    const headers = { ...(await signed(method, url, options, now())), ...init.headers }
    // The time ends with the answer's headers: its body is read as slowly as its reader wants.
    const late = new AbortController()
    const timer = setTimeout(() => late.abort(new Error('the store did not answer in time')), ms)
    try {
      return await fetch(url, {
        ...init,
        method,
        headers,
        redirect: 'manual',
        signal: late.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    async put(key, body, size) {
      try {
        const response = await ask('PUT', key, SEND_MS + answerMs, {
          body,
          headers: { 'content-length': String(size) },
          duplex: 'half',
        } as RequestInit)
        if (!response.ok) return await refused('a file to keep', response)
        await response.body?.cancel()
        return ok(undefined)
      } catch (cause) {
        await body.cancel(cause).catch(() => undefined)
        return unavailable(cause)
      }
    },
    async get(key) {
      try {
        const response = await ask('GET', key, answerMs)
        if (response.ok) return ok((response.body ?? new Blob([]).stream()) as Bytes)
        if (response.status !== 404) return await refused('a file to read', response)
        const code = await codeOf(response)
        return code === 'NoSuchKey'
          ? ok(null)
          : unavailable(new Error(`the store answered 404 (${code}) to a file to read`))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async remove(key) {
      try {
        const response = await ask('DELETE', key, answerMs)
        if (!response.ok) {
          if (response.status !== 404) return await refused('a file to remove', response)
          const code = await codeOf(response)
          if (code !== 'NoSuchKey')
            return unavailable(new Error(`the store answered 404 (${code}) to a file to remove`))
        } else await response.body?.cancel()
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
