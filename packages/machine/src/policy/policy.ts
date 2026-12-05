// The machine's local policy, which the person writes in settings.json and the hub cannot widen:
// every request from the hub goes through these decisions, and nothing the hub sends changes them.
// The decisions are pure: callers resolve real paths before asking.

import { isAbsolute, relative, sep } from 'node:path'
import type { LocalServerConfig } from '../protocol/frames.ts'
import { fail, ok, type Result } from '../result.ts'

export type Folder = { readonly path: string; readonly readOnly: boolean }

/** The actions that can require a confirmation on the machine itself. */
export const CONFIRMABLE = ['read', 'write', 'command', 'process', 'local-server'] as const
export type ConfirmableAction = (typeof CONFIRMABLE)[number]

export type Policy = {
  /** The folders the machine exposes, as absolute real paths. */
  readonly folders: readonly Folder[]
  /** Patterns of allowed commands, where `*` matches anything; deny wins over allow. */
  readonly commands: { readonly allow: readonly string[]; readonly deny: readonly string[] }
  readonly confirm: readonly ConfirmableAction[]
  /** Names of the Local servers the machine runs, or `*` for all; their command must be allowed. */
  readonly localServers: readonly string[]
}

/** The policy of a machine without settings: it exposes nothing and runs nothing. */
export const closedPolicy: Policy = {
  folders: [],
  commands: { allow: [], deny: [] },
  confirm: [],
  localServers: [],
}

export type PolicyRefusal =
  | { readonly _tag: 'OutsideFolders'; readonly path: string }
  | { readonly _tag: 'ReadOnlyFolder'; readonly path: string }
  | { readonly _tag: 'CommandNotAllowed'; readonly command: string; readonly reason: string }
  | { readonly _tag: 'LocalServerNotAllowed'; readonly name: string; readonly reason: string }

const inside = (child: string, parent: string) => {
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

/** Whether the policy lets `access` happen at `realPath`, an absolute path with links resolved. */
export function checkPath(
  policy: Policy,
  realPath: string,
  access: 'read' | 'write',
): Result<void, PolicyRefusal> {
  const holding = policy.folders.filter((f) => inside(realPath, f.path))
  if (holding.length === 0) return fail({ _tag: 'OutsideFolders', path: realPath })
  if (access === 'write' && holding.every((f) => f.readOnly)) {
    return fail({ _tag: 'ReadOnlyFolder', path: realPath })
  }
  return ok(undefined)
}

const escape = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')

/** `git *` matches `git` alone and `git` with any arguments; `*` elsewhere matches anything. */
function matches(pattern: string, command: string): boolean {
  const trimmed = pattern.trim()
  const body = trimmed.endsWith(' *') ? trimmed.slice(0, -2) : trimmed
  const source = escape(body).replaceAll('*', '.*')
  const regex = new RegExp(trimmed.endsWith(' *') ? `^${source}( .*)?$` : `^${source}$`, 's')
  return regex.test(command)
}

// Splitting ignores quotes on purpose: a quoted operator gives more segments to check, which can
// refuse a command, never let one through.
const OPERATORS = /&&|\|\||;|\||&|\n/
const SUBSTITUTION = /\$\(|`|<\(|>\(/
/**
 * Redirections that touch no file: one descriptor copied onto another, such as `2>&1`, and
 * output thrown into `/dev/null`.
 */
const HARMLESS_REDIRECTION = /\d*[<>]&(\d+|-)|(\d*|&)>>?\s*\/dev\/null(?=\s|$|[;&|])/g
/** A redirection the shell does itself: it reads or writes a file whichever program runs. */
const REDIRECTION = /[<>]/

/**
 * Whether the policy lets the shell run `command`. Each part between shell operators must match an
 * allowed pattern and no denied one. A command substitution hides a command from this check, so it
 * passes only when every command is allowed, and so does a redirection to a file, which the shell
 * opens itself. The policy decides which programs start; what they do once started is the business
 * of a sandbox.
 */
export function checkCommand(policy: Policy, command: string): Result<void, PolicyRefusal> {
  const refuse = (reason: string) => fail({ _tag: 'CommandNotAllowed' as const, command, reason })
  const { allow, deny } = policy.commands
  const allowsAll = allow.some((p) => p.trim() === '*')
  if (SUBSTITUTION.test(command) && !allowsAll) {
    return refuse('a command substitution needs every command to be allowed')
  }
  // The shell opens a redirection's file itself, outside the folders the policy exposes; like a
  // substitution, it passes only when every command is allowed.
  const unredirected = command.replace(HARMLESS_REDIRECTION, ' ')
  if (REDIRECTION.test(unredirected) && !allowsAll) {
    return refuse('a redirection to a file needs every command to be allowed')
  }
  const segments = unredirected
    .split(OPERATORS)
    .map((s) => s.trim())
    .filter((s) => s !== '')
  if (segments.length === 0) return refuse('the command is empty')
  for (const segment of segments) {
    const denied = deny.find((p) => matches(p, segment))
    if (denied !== undefined) return refuse(`"${segment}" matches the denied pattern "${denied}"`)
    if (!allow.some((p) => matches(p, segment))) {
      return refuse(`"${segment}" matches no allowed pattern`)
    }
  }
  return ok(undefined)
}

/** Shell-quotes an argument, so that a Local server's command line reads as the shell would. */
const quote = (arg: string) =>
  /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`

/** The command line of a Local server, as the command policy checks it. */
export const commandLine = (server: LocalServerConfig): string =>
  [server.command, ...server.args].map(quote).join(' ')

/** Whether the policy lets the machine run a Local server whose configuration the hub holds. */
export function checkLocalServer(
  policy: Policy,
  server: LocalServerConfig,
): Result<void, PolicyRefusal> {
  if (!policy.localServers.some((n) => n === '*' || n === server.name)) {
    return fail({
      _tag: 'LocalServerNotAllowed',
      name: server.name,
      reason: 'its name is not in localServers',
    })
  }
  const command = checkCommand(policy, commandLine(server))
  if (!command.ok) {
    return fail({
      _tag: 'LocalServerNotAllowed',
      name: server.name,
      reason: command.failure._tag === 'CommandNotAllowed' ? command.failure.reason : 'refused',
    })
  }
  return ok(undefined)
}

export const needsConfirmation = (policy: Policy, action: ConfirmableAction): boolean =>
  policy.confirm.includes(action)
