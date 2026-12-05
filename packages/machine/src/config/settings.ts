// settings.json: the local policy the person writes. It holds no secret, so it can live in a
// dotfiles repository. The machine only reads it.

import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import {
  CONFIRMABLE,
  type ConfirmableAction,
  closedPolicy,
  type Folder,
  type Policy,
} from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'

export type SettingsFailure =
  | { readonly _tag: 'SettingsUnreadable'; readonly path: string; readonly cause: unknown }
  | { readonly _tag: 'SettingsInvalid'; readonly path: string; readonly problems: string[] }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: unknown, field: string, problems: string[]): string[] => {
  if (value === undefined) return []
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return value
  problems.push(`${field} must be a list of strings`)
  return []
}

/** A folder as written, with `~` for the home folder, as its absolute real path. */
async function realFolder(path: string, home: string): Promise<string | null> {
  const expanded = path === '~' ? home : path.startsWith('~/') ? join(home, path.slice(2)) : path
  if (!isAbsolute(expanded)) return null
  try {
    return await realpath(expanded)
  } catch {
    // A folder that does not exist yet keeps its written path; nothing inside it can exist either.
    return resolve(expanded)
  }
}

/**
 * The policy in the settings file at `path`. A missing file gives the closed policy, which exposes
 * nothing; a file that cannot be read or holds an invalid policy is a failure, never a guess.
 */
export async function readSettings(
  path: string,
  home: string,
): Promise<Result<Policy, SettingsFailure>> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (cause) {
    if ((cause as { code?: string }).code === 'ENOENT') return ok(closedPolicy)
    return fail({ _tag: 'SettingsUnreadable', path, cause })
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return fail({ _tag: 'SettingsInvalid', path, problems: ['the file is not JSON'] })
  }
  if (!isObject(raw)) {
    return fail({ _tag: 'SettingsInvalid', path, problems: ['the file must hold an object'] })
  }
  const problems: string[] = []

  const folders: Folder[] = []
  const rawFolders = raw.folders ?? []
  if (!Array.isArray(rawFolders)) problems.push('folders must be a list')
  else {
    for (const [i, entry] of rawFolders.entries()) {
      const written = typeof entry === 'string' ? entry : isObject(entry) ? entry.path : undefined
      const readOnly = isObject(entry) && entry.readOnly === true
      if (typeof written !== 'string') {
        problems.push(`folders[${i}] must be a path or { "path", "readOnly" }`)
        continue
      }
      const real = await realFolder(written, home)
      if (real === null) problems.push(`folders[${i}] must be absolute or start with ~/`)
      else folders.push({ path: real, readOnly })
    }
  }

  const commands = raw.commands ?? {}
  if (!isObject(commands)) problems.push('commands must be { "allow": [...], "deny": [...] }')
  const allow = isObject(commands) ? strings(commands.allow, 'commands.allow', problems) : []
  const deny = isObject(commands) ? strings(commands.deny, 'commands.deny', problems) : []

  const confirm = strings(raw.confirm, 'confirm', problems)
  for (const action of confirm) {
    if (!(CONFIRMABLE as readonly string[]).includes(action)) {
      problems.push(`confirm holds "${action}", which is none of ${CONFIRMABLE.join(', ')}`)
    }
  }
  const localServers = strings(raw.localServers, 'localServers', problems)

  if (problems.length > 0) return fail({ _tag: 'SettingsInvalid', path, problems })
  return ok({
    folders,
    commands: { allow, deny },
    confirm: confirm as ConfirmableAction[],
    localServers,
  })
}
