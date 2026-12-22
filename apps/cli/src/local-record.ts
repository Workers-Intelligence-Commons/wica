// The record of the local server while it runs: its address and its launch token, which the command
// line's other commands read to reach it, as Jupyter's runtime files do. Only the person can read
// it, and Wica removes it when it stops.

import {
  type FileResult,
  isRecord,
  readJson,
  removeFile,
  writeJson,
} from '@workers-intelligence-commons/wica-json-files'

export type LocalServerRecord = {
  /** Wica's address on the loopback, such as `http://127.0.0.1:41234`. */
  readonly url: string
  readonly launchToken: string
  /** The process that serves Wica. */
  readonly pid: number
}

/** Whether the person's process `pid` runs; one of another user's counts as none. */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * The local server that runs now, or `null` when none does. A record left by a process that died
 * counts as none.
 */
export async function runningLocalServer(
  path: string,
): Promise<FileResult<LocalServerRecord | null>> {
  const read = await readJson(path)
  if (!read.ok) return read
  const v = read.value
  if (v === null) return { ok: true, value: null }
  if (
    !isRecord(v) ||
    typeof v.url !== 'string' ||
    typeof v.launchToken !== 'string' ||
    typeof v.pid !== 'number'
  ) {
    return { ok: false, failure: { _tag: 'FileInvalid', path } }
  }
  const record = { url: v.url, launchToken: v.launchToken, pid: v.pid }
  return { ok: true, value: alive(record.pid) ? record : null }
}

export const writeLocalServer = (path: string, record: LocalServerRecord) => writeJson(path, record)
export const removeLocalServer = (path: string) => removeFile(path)

/** The address that signs the browser in to the local server. */
export const launchUrl = (record: Pick<LocalServerRecord, 'url' | 'launchToken'>) =>
  `${record.url}/auth/launch?token=${encodeURIComponent(record.launchToken)}`

export type LaunchFailure =
  | { readonly _tag: 'WicaUnreachable'; readonly cause: unknown }
  | { readonly _tag: 'LaunchRefused'; readonly status: number }

/**
 * Exchanges the launch token for a session, as the browser does, and returns the session's cookie
 * for the command line's own requests to the local server.
 */
export async function launchSession(
  record: Pick<LocalServerRecord, 'url' | 'launchToken'>,
): Promise<{ ok: true; value: string } | { ok: false; failure: LaunchFailure }> {
  let response: Response
  try {
    response = await fetch(launchUrl(record), { redirect: 'manual' })
  } catch (cause) {
    return { ok: false, failure: { _tag: 'WicaUnreachable', cause } }
  }
  const cookie = response.headers.get('set-cookie')?.split(';')[0]
  if (response.status !== 303 || cookie === undefined) {
    return { ok: false, failure: { _tag: 'LaunchRefused', status: response.status } }
  }
  return { ok: true, value: cookie }
}

/** An access token for an editor of this computer, from the launch token of the local server. */
export async function launchEditor(
  record: Pick<LocalServerRecord, 'url' | 'launchToken'>,
): Promise<{ ok: true; value: string } | { ok: false; failure: LaunchFailure }> {
  let response: Response
  try {
    response = await fetch(new URL('/auth/launch', record.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: record.launchToken }),
    })
  } catch (cause) {
    return { ok: false, failure: { _tag: 'WicaUnreachable', cause } }
  }
  const body = (await response.json().catch(() => null)) as { access_token?: unknown } | null
  return response.ok && typeof body?.access_token === 'string'
    ? { ok: true, value: body.access_token }
    : { ok: false, failure: { _tag: 'LaunchRefused', status: response.status } }
}
