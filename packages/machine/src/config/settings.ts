// settings.json: the local policy the person writes. It holds no secret, so it can live in a
// dotfiles repository. The machine reads it, and adds to it only the rules its person asks for by
// answering "always" (ADR 0048); Wica never reads nor writes it.

import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  CONFIRMABLE,
  type ComputerUse,
  type ConfirmableAction,
  closedPolicy,
  type Destination,
  type Folder,
  parseDestination,
  type Policy,
  type SettingsAddition,
} from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'
import { addToList, setKey } from './json-edit.ts'

export type SettingsFailure =
  | { readonly _tag: 'SettingsUnreadable'; readonly path: string; readonly cause: unknown }
  | { readonly _tag: 'SettingsInvalid'; readonly path: string; readonly problems: string[] }

/** Why a rule could not be added: the file changed into something the machine cannot add to. */
export type SettingsWriteFailure =
  | SettingsFailure
  | { readonly _tag: 'SettingsUnwritable'; readonly path: string; readonly cause: unknown }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: unknown, field: string, problems: string[]): string[] => {
  if (value === undefined) return []
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return value
  problems.push(`${field} must be a list of strings`)
  return []
}

/** `path` as written, with `~` for the home folder. */
export const homePath = (path: string, home: string): string =>
  path === '~' ? home : path.startsWith('~/') ? join(home, path.slice(2)) : path

/** The real path of the folder at `path`, or `null` when no folder is there. */
export async function folderAt(path: string): Promise<string | null> {
  try {
    const real = await realpath(path)
    return (await stat(real)).isDirectory() ? real : null
  } catch {
    return null
  }
}

/** How many letters to add, remove or change to go from `a` to `b`, whatever their case. */
function distance(a: string, b: string): number {
  const [from, to] = [[...a.toLowerCase()], [...b.toLowerCase()]]
  let row = to.map((_, i) => i + 1)
  for (const [i, letter] of from.entries()) {
    let [left, above] = [i + 1, i]
    row = row.map((up, j) => {
      left = Math.min(left + 1, up + 1, above + (letter === to[j] ? 0 : 1))
      above = up
      return left
    })
  }
  return row.at(-1) ?? from.length
}

/**
 * The one folder beside the missing `path` whose name is a slip away from its own, such as
 * `Projects` for `project`; `null` when there is none, or when several are as close.
 */
export async function folderNear(path: string): Promise<string | null> {
  const [parent, name] = [dirname(path), basename(path)]
  const entries = await readdir(parent, { withFileTypes: true }).catch(() => [])
  const close = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, far: distance(name, entry.name) }))
    // A short name is a slip away from too many others.
    .filter(({ far }) => far <= Math.min(2, Math.floor(name.length / 3)))
    .toSorted((a, b) => a.far - b.far)
  const [first, second] = close
  return first === undefined || first.far === second?.far ? null : join(parent, first.name)
}

/** A folder as written, with `~` for the home folder, as its absolute real path. */
export async function realFolder(path: string, home: string): Promise<string | null> {
  const expanded = homePath(path, home)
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

  const shell = raw.shell ?? null
  if (shell !== null && (typeof shell !== 'string' || shell.trim() === ''))
    problems.push('shell must be the name of an account')

  const confirm = strings(raw.confirm, 'confirm', problems)
  for (const action of confirm) {
    if (!(CONFIRMABLE as readonly string[]).includes(action)) {
      problems.push(`confirm holds "${action}", which is none of ${CONFIRMABLE.join(', ')}`)
    }
  }
  const localServers = strings(raw.localServers, 'localServers', problems)
  const deniedLocalServers = strings(raw.deniedLocalServers, 'deniedLocalServers', problems)
  const programs = strings(raw.programs, 'programs', problems)
  const deniedPrograms = strings(raw.deniedPrograms, 'deniedPrograms', problems)

  const deniedFolders: string[] = []
  for (const [i, written] of strings(raw.deniedFolders, 'deniedFolders', problems).entries()) {
    const real = await realFolder(written, home)
    if (real === null) problems.push(`deniedFolders[${i}] must be absolute or start with ~/`)
    else deniedFolders.push(real)
  }

  const rawDestinations = raw.destinations ?? {}
  if (!isObject(rawDestinations))
    problems.push('destinations must be { "allow": [...], "deny": [...] }')
  const destinations = (list: 'allow' | 'deny'): Destination[] => {
    if (!isObject(rawDestinations)) return []
    const field = `destinations.${list}`
    return strings(rawDestinations[list], field, problems).flatMap((written, i) => {
      const parsed = parseDestination(written)
      if (parsed === null)
        problems.push(
          `${field}[${i}] must be [http:// or https://]host[:port], such as http://100.80.0.1:8080`,
        )
      return parsed === null ? [] : [parsed]
    })
  }

  const rawComputer = raw.computer ?? {}
  const use = isObject(rawComputer) ? (rawComputer.use ?? 'none') : null
  if (use !== 'none' && use !== 'apps' && use !== 'all')
    problems.push('computer must be { "use": "none", "apps" or "all", "apps": [...] }')
  const apps = strings(isObject(rawComputer) ? rawComputer.apps : [], 'computer.apps', problems)

  const policy: Policy = {
    folders,
    deniedFolders,
    shell: typeof shell === 'string' ? shell.trim() : null,
    confirm: confirm as ConfirmableAction[],
    localServers,
    deniedLocalServers,
    programs,
    deniedPrograms,
    destinations: { allow: destinations('allow'), deny: destinations('deny') },
    computer: { use: use as ComputerUse['use'], apps },
  }
  if (problems.length > 0) return fail({ _tag: 'SettingsInvalid', path, problems })
  return ok(policy)
}

/** `path` as a rule writes it: under the home folder, with `~`. */
export function writtenPath(path: string, home: string): string {
  const rel = relative(home, path)
  if (rel === '') return '~'
  return isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`) ? path : `~/${rel}`
}

/**
 * The machine's settings while it runs: the policy every request is checked against, and the
 * rules its person's answers add. Each addition rewrites settings.json with only the added values
 * changed, then reads the file again, so the policy holds what the person wrote meanwhile too.
 * Whatever the file exposes, the policy never exposes `own`, the folders where Wica keeps what
 * opens it as the person and what decides for the machine: no agent reads or widens them.
 */
export class LiveSettings {
  readonly #path: string
  readonly #home: string
  readonly #own: readonly string[]
  readonly #listeners = new Set<() => void>()
  #policy: Policy
  #writing: Promise<unknown> = Promise.resolve()

  constructor(path: string, home: string, policy: Policy, own: readonly string[] = []) {
    this.#path = path
    this.#home = home
    this.#own = own
    this.#policy = this.#closing(policy)
  }

  get policy(): Policy {
    return this.#policy
  }

  #closing(policy: Policy): Policy {
    return { ...policy, deniedFolders: [...policy.deniedFolders, ...this.#own] }
  }

  /** Hears each time the settings were read again. */
  onChange(listener: () => void): void {
    this.#listeners.add(listener)
  }

  get path(): string {
    return this.#path
  }

  /** The folder `~` means in the settings. */
  get home(): string {
    return this.#home
  }

  /** Adds `additions` to settings.json, one write at a time. */
  add(additions: readonly SettingsAddition[]): Promise<Result<void, SettingsWriteFailure>> {
    return this.#change(async (text) => {
      let next = text
      for (const { list, value } of additions) next = addToList(next, list, value)
      return next
    })
  }

  /** Sets the top-level `key` of settings.json to what `next` makes of its value. */
  set(
    key: string,
    next: (current: unknown) => Promise<unknown>,
  ): Promise<Result<void, SettingsWriteFailure>> {
    return this.#change(async (text) => {
      const raw: unknown = text === null || text.trim() === '' ? {} : JSON.parse(text)
      return setKey(text, key, await next(isObject(raw) ? raw[key] : undefined))
    })
  }

  /** Reads settings.json again, as another program may have changed it. */
  reload(): Promise<Result<void, SettingsFailure>> {
    const done = this.#writing.then(() => this.#read())
    this.#writing = done.catch(() => undefined)
    return done
  }

  async #read(): Promise<Result<void, SettingsFailure>> {
    const read = await readSettings(this.#path, this.#home)
    if (!read.ok) return read
    this.#policy = this.#closing(read.value)
    for (const listener of this.#listeners) listener()
    return ok(undefined)
  }

  /** Rewrites settings.json as `edit` gives it, one write at a time. */
  #change(
    edit: (text: string | null) => Promise<string | null>,
  ): Promise<Result<void, SettingsWriteFailure>> {
    const done = this.#writing.then(() => this.#write(edit))
    this.#writing = done.catch(() => undefined)
    return done
  }

  async #write(
    edit: (text: string | null) => Promise<string | null>,
  ): Promise<Result<void, SettingsWriteFailure>> {
    const path = this.#path
    let text: string | null
    try {
      text = await readFile(path, 'utf8')
    } catch (cause) {
      if ((cause as { code?: string }).code !== 'ENOENT')
        return fail({ _tag: 'SettingsUnreadable', path, cause })
      text = null
    }
    let next = text
    try {
      next = await edit(text)
    } catch {
      return fail({
        _tag: 'SettingsInvalid',
        path,
        problems: ['the file is not a JSON object the machine can change'],
      })
    }
    if (next !== text) {
      // A new file next to it, then renamed over it: a reader never sees half of it.
      const temporary = `${path}.${crypto.randomUUID()}.tmp`
      try {
        const mode = text === null ? 0o644 : (await stat(path)).mode & 0o777
        await mkdir(dirname(path), { recursive: true })
        await writeFile(temporary, next ?? '', { mode })
        await rename(temporary, path)
      } catch (cause) {
        await rm(temporary, { force: true }).catch(() => undefined)
        return fail({ _tag: 'SettingsUnwritable', path, cause })
      }
    }
    return this.#read()
  }
}
