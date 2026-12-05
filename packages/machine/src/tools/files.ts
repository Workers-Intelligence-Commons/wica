// File tools. Each path goes through the policy after its links are resolved, so a link inside an
// exposed folder does not lead out of it.

import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { checkPath } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'
import { confirmed, type Guard, type ToolFailure, type ToolOutcome } from './outcome.ts'

/** Real path of the closest existing ancestor, with the rest of the path appended. */
async function realExisting(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch {
    const parent = dirname(path)
    if (parent === path) return path
    return join(await realExisting(parent), relative(parent, path))
  }
}

/**
 * The real path the policy allows for `path`. A relative path is relative to the first exposed
 * folder, which is the machine's working folder.
 */
export async function allowedPath(
  guard: Guard,
  path: string,
  access: 'read' | 'write',
): Promise<Result<string, ToolFailure>> {
  const base = guard.policy.folders[0]?.path
  if (!isAbsolute(path) && base === undefined) {
    return fail({ _tag: 'OutsideFolders', path })
  }
  const real = await realExisting(isAbsolute(path) ? resolve(path) : resolve(base as string, path))
  const allowed = checkPath(guard.policy, real, access)
  return allowed.ok ? ok(real) : allowed
}

const failed = (error: unknown): { ok: false; failure: ToolFailure } => {
  const code = (error as { code?: string }).code
  if (code === 'ENOENT')
    return fail({ _tag: 'NotFound', what: (error as { path?: string }).path ?? 'file' })
  return fail({ _tag: 'Failed', message: error instanceof Error ? error.message : String(error) })
}

/** Lines `offset` (from 0) to `offset + limit` of a text file. */
export async function readTextFile(
  guard: Guard,
  input: { path: string; offset?: number | undefined; limit?: number | undefined },
): Promise<ToolOutcome> {
  const path = await allowedPath(guard, input.path, 'read')
  if (!path.ok) return path
  const asked = await confirmed(guard, 'read', `read ${path.value}`)
  if (!asked.ok) return asked
  try {
    const text = await readFile(path.value, 'utf8')
    if (input.offset === undefined && input.limit === undefined) return ok(text)
    const lines = text.split('\n')
    const start = input.offset ?? 0
    return ok(
      lines.slice(start, input.limit === undefined ? undefined : start + input.limit).join('\n'),
    )
  } catch (error) {
    return failed(error)
  }
}

export async function listFolder(guard: Guard, input: { path: string }): Promise<ToolOutcome> {
  const path = await allowedPath(guard, input.path, 'read')
  if (!path.ok) return path
  const asked = await confirmed(guard, 'read', `list ${path.value}`)
  if (!asked.ok) return asked
  try {
    const entries = await readdir(path.value, { withFileTypes: true })
    return ok(
      entries
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
        .toSorted()
        .join('\n'),
    )
  } catch (error) {
    return failed(error)
  }
}

export async function writeTextFile(
  guard: Guard,
  input: { path: string; content: string },
): Promise<ToolOutcome> {
  const path = await allowedPath(guard, input.path, 'write')
  if (!path.ok) return path
  const asked = await confirmed(
    guard,
    'write',
    `write ${input.content.length} characters to ${path.value}`,
  )
  if (!asked.ok) return asked
  try {
    await mkdir(dirname(path.value), { recursive: true })
    await writeFile(path.value, input.content, 'utf8')
    return ok(`Written: ${path.value} (${input.content.length} characters)`)
  } catch (error) {
    return failed(error)
  }
}

/**
 * Replaces `oldText` with `newText` in a file. `oldText` must occur exactly once, unless `all`,
 * so that an edit never lands somewhere the caller did not mean.
 */
export async function editTextFile(
  guard: Guard,
  input: { path: string; oldText: string; newText: string; all?: boolean | undefined },
): Promise<ToolOutcome> {
  const path = await allowedPath(guard, input.path, 'write')
  if (!path.ok) return path
  if (input.oldText === '')
    return fail({ _tag: 'InvalidInput', message: 'the text to replace is empty' })
  let text: string
  try {
    text = await readFile(path.value, 'utf8')
  } catch (error) {
    return failed(error)
  }
  const count = text.split(input.oldText).length - 1
  if (count === 0) return fail({ _tag: 'NotFound', what: `the text to replace in ${path.value}` })
  if (count > 1 && !input.all) {
    return fail({
      _tag: 'InvalidInput',
      message: `the text to replace occurs ${count} times in ${path.value}; give more context or set "all"`,
    })
  }
  const asked = await confirmed(guard, 'write', `edit ${path.value}`)
  if (!asked.ok) return asked
  try {
    await writeFile(path.value, text.split(input.oldText).join(input.newText), 'utf8')
    return ok(`Edited: ${path.value} (${count} replacement${count === 1 ? '' : 's'})`)
  } catch (error) {
    return failed(error)
  }
}
