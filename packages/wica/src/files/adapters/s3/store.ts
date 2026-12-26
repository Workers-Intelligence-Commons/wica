import { fail, ok, type Result } from '../../../result.ts'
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
  /**
   * How long the service may stay silent: before it answers a request it has received whole, or
   * before it takes or gives the next bytes of a file.
   */
  readonly answerMs?: number
}

/** Long enough for a service to store a large file it has received, short enough for a person. */
const ANSWER_MS = 30_000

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

const emptied = async (response: Response) => {
  await response.body?.cancel()
  return ok(undefined)
}

/** Stops a request once the service has been silent for `ms`, counted from each `wait`. */
function silence(ms: number) {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const rest = () => clearTimeout(timer)
  return {
    signal: stop.signal,
    /** The service has the next step to make. */
    wait() {
      rest()
      timer = setTimeout(
        () => stop.abort(new Error(`the store did not answer for ${ms / 1000} seconds`)),
        ms,
      )
    },
    /** Someone else has: the sender, the reader, or nobody any more. */
    rest,
  }
}

type Silence = ReturnType<typeof silence>

/** `body`, which calls `before` as it asks for the next bytes and `after` once they came. */
function paced(body: Bytes, before: () => void, after: () => void, end: () => void): Bytes {
  const reader = body.getReader()
  return new ReadableStream(
    {
      async pull(controller) {
        before()
        try {
          const { done, value } = await reader.read()
          if (done) {
            end()
            controller.close()
          } else {
            after()
            controller.enqueue(value)
          }
        } catch (cause) {
          end()
          throw cause
        }
      },
      async cancel(reason) {
        end()
        await reader.cancel(reason)
      },
    },
    { highWaterMark: 0 },
  )
}

/** Files in a bucket of any service that speaks S3. */
export function s3Objects(options: S3Options): ObjectStore {
  const { endpoint, bucket } = options
  const now = options.now ?? (() => new Date())
  const base = endpoint.includes('{bucket}')
    ? endpoint.replace('{bucket}', bucket)
    : `${endpoint.replace(/\/+$/u, '')}/${bucket}`
  const answerMs = options.answerMs ?? ANSWER_MS

  /** Asks the service, and gives its answer to `read` before the silence stops being counted. */
  async function ask<T>(
    method: string,
    key: string,
    read: (response: Response, quiet: Silence) => Promise<Result<T, StorageUnavailable>>,
    init: (quiet: Silence) => RequestInit = () => ({}),
  ): Promise<Result<T, StorageUnavailable>> {
    const quiet = silence(answerMs)
    try {
      const url = new URL(`${base.replace(/\/+$/u, '')}/${encodeURIComponent(key)}`)
      const more = init(quiet)
      const headers = { ...(await signed(method, url, options, now())), ...more.headers }
      quiet.wait()
      const response = await fetch(url, {
        ...more,
        method,
        headers,
        redirect: 'manual',
        signal: quiet.signal,
      })
      quiet.wait()
      return await read(response, quiet)
    } catch (cause) {
      return unavailable(quiet.signal.aborted ? quiet.signal.reason : cause)
    } finally {
      quiet.rest()
    }
  }

  return {
    async put(key, body, size) {
      let sent: Bytes | undefined
      const kept = await ask(
        'PUT',
        key,
        (response) => (response.ok ? emptied(response) : refused('a file to keep', response)),
        (quiet) => {
          // While the sender has the next bytes to give, the service has nothing to do.
          sent = paced(body, quiet.rest, quiet.wait, quiet.wait)
          return {
            body: sent,
            headers: { 'content-length': String(size) },
            duplex: 'half',
          } as RequestInit
        },
      )
      if (!kept.ok) await sent?.cancel(kept.failure.cause).catch(() => undefined)
      return kept
    },
    get: (key) =>
      ask<Bytes | null>('GET', key, async (response, quiet) => {
        if (response.ok) {
          const body = (response.body ?? new Blob([]).stream()) as Bytes
          return ok(paced(body, quiet.wait, quiet.rest, quiet.rest))
        }
        if (response.status !== 404) return refused('a file to read', response)
        const code = await codeOf(response)
        return code === 'NoSuchKey'
          ? ok(null)
          : unavailable(new Error(`the store answered 404 (${code}) to a file to read`))
      }),
    remove: (key) =>
      ask('DELETE', key, async (response) => {
        if (response.ok) return emptied(response)
        if (response.status !== 404) return refused('a file to remove', response)
        const code = await codeOf(response)
        return code === 'NoSuchKey'
          ? ok(undefined)
          : unavailable(new Error(`the store answered 404 (${code}) to a file to remove`))
      }),
  }
}
