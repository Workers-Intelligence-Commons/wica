// The JSON files of the command line and its packages. Each is written aside then renamed, so a
// reader never finds half of one, and only the person can read it, because some hold credentials.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export type FileFailure =
  | { readonly _tag: 'FileUnreadable'; readonly path: string; readonly cause: unknown }
  | { readonly _tag: 'FileInvalid'; readonly path: string }
  | { readonly _tag: 'FileUnwritable'; readonly path: string; readonly cause: unknown }

export type FileResult<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly failure: FileFailure }

/** The JSON value at `path`, or `null` when there is no such file. */
export async function readJson(path: string): Promise<FileResult<unknown>> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (cause) {
    if ((cause as { code?: string }).code === 'ENOENT') return { ok: true, value: null }
    return { ok: false, failure: { _tag: 'FileUnreadable', path, cause } }
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false, failure: { _tag: 'FileInvalid', path } }
  }
}

export async function writeJson(path: string, value: unknown): Promise<FileResult<void>> {
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    const temporary = `${path}.${crypto.randomUUID()}.tmp`
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    await rename(temporary, path)
    return { ok: true, value: undefined }
  } catch (cause) {
    return { ok: false, failure: { _tag: 'FileUnwritable', path, cause } }
  }
}

/** Removes the file at `path`, if there is one. */
export async function removeFile(path: string): Promise<void> {
  await rm(path, { force: true })
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
