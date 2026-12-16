// The machine's local policy, which the person writes in settings.json and Wica cannot widen:
// every request from Wica goes through these decisions, and nothing Wica sends changes them.
// The decisions are pure: callers resolve real paths and names before asking.
//
// Each decision allows, denies, or finds that the settings decide nothing, and then names the
// rule that would allow the request and the one that would deny it, which the machine writes
// when its person answers "always" (ADR 0048). A rule that denies wins over one that allows.

import { isAbsolute, relative, sep } from 'node:path'
import type { LocalServerConfig } from '../protocol/frames.ts'
import { type Address, inRange, isMetadataAddress, parseRange, type Range } from './addresses.ts'

export type Folder = { readonly path: string; readonly readOnly: boolean }

/** The actions that can require a confirmation on the machine itself. */
export const CONFIRMABLE = [
  'read',
  'write',
  'command',
  'process',
  'local-server',
  'forward',
  'program',
] as const
export type ConfirmableAction = (typeof CONFIRMABLE)[number]

/**
 * A destination of forwarded HTTP requests as the settings write it: `[scheme://]host[:port]`,
 * where the host is a name, `*.` and a domain for its subdomains, an IP address, or a range such
 * as `100.64.0.0/10` or `[fd7a:115c:a1e0::]/48`. Without a scheme it is `http` or `https`; without
 * a port, any port.
 */
export type Destination = {
  readonly written: string
  readonly scheme: 'http' | 'https' | null
  readonly host:
    | { readonly kind: 'name'; readonly name: string }
    | { readonly kind: 'range'; readonly range: Range }
  readonly port: number | null
}

export type Policy = {
  /** The folders the machine exposes, as absolute real paths. */
  readonly folders: readonly Folder[]
  /** Paths the machine never exposes, as absolute real paths, even inside an exposed folder. */
  readonly deniedFolders: readonly string[]
  /** Patterns of allowed commands, where `*` matches anything; deny wins over allow. */
  readonly commands: { readonly allow: readonly string[]; readonly deny: readonly string[] }
  readonly confirm: readonly ConfirmableAction[]
  /** Names of the Local servers the machine runs, or `*` for all; their command must be allowed. */
  readonly localServers: readonly string[]
  /** Names of the Local servers the machine never runs. */
  readonly deniedLocalServers: readonly string[]
  /** Names of the programs whose lent tools the machine passes on to Wica (ADR 0053). */
  readonly programs: readonly string[]
  /** Names of the programs whose lent tools the machine never passes on. */
  readonly deniedPrograms: readonly string[]
  /** Where the machine forwards HTTP requests for Wica (ADR 0047); deny wins over allow. */
  readonly destinations: {
    readonly allow: readonly Destination[]
    readonly deny: readonly Destination[]
  }
}

/** The policy of a machine without settings: it exposes nothing and runs nothing. */
export const closedPolicy: Policy = {
  folders: [],
  deniedFolders: [],
  commands: { allow: [], deny: [] },
  confirm: [],
  localServers: [],
  deniedLocalServers: [],
  programs: [],
  deniedPrograms: [],
  destinations: { allow: [], deny: [] },
}

export type PolicyRefusal =
  | { readonly _tag: 'OutsideFolders'; readonly path: string }
  | { readonly _tag: 'DeniedFolder'; readonly path: string }
  | { readonly _tag: 'ReadOnlyFolder'; readonly path: string }
  | { readonly _tag: 'CommandNotAllowed'; readonly command: string; readonly reason: string }
  | { readonly _tag: 'LocalServerNotAllowed'; readonly name: string; readonly reason: string }
  | { readonly _tag: 'ProgramNotAllowed'; readonly name: string; readonly reason: string }
  | { readonly _tag: 'DestinationNotAllowed'; readonly url: string; readonly reason: string }

/** One value added at the end of a list of settings.json, named by its path of keys. */
export type SettingsAddition = { readonly list: readonly string[]; readonly value: unknown }

/** What a decision finds. */
export type Decision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny'; readonly refusal: PolicyRefusal }
  /**
   * The settings decide nothing. `refusal` is what the machine answers when nobody can be asked;
   * `allow` and `deny` are the additions that would decide it either way.
   */
  | {
      readonly kind: 'ask'
      readonly refusal: PolicyRefusal
      readonly allow: readonly SettingsAddition[]
      readonly deny: readonly SettingsAddition[]
    }

const allowed: Decision = { kind: 'allow' }
const denied = (refusal: PolicyRefusal): Decision => ({ kind: 'deny', refusal })

const inside = (child: string, parent: string) => {
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

/**
 * Whether the policy lets `access` happen at `realPath`, an absolute path with links resolved.
 * `written` is the path as the rule that answers would write it, such as `~/notes`.
 */
export function checkPath(
  policy: Policy,
  realPath: string,
  access: 'read' | 'write',
  written: string = realPath,
): Decision {
  if (policy.deniedFolders.some((d) => inside(realPath, d)))
    return denied({ _tag: 'DeniedFolder', path: realPath })
  const holding = policy.folders.filter((f) => inside(realPath, f.path))
  if (holding.length === 0) {
    return {
      kind: 'ask',
      refusal: { _tag: 'OutsideFolders', path: realPath },
      allow: [
        {
          list: ['folders'],
          value: access === 'read' ? { path: written, readOnly: true } : written,
        },
      ],
      deny: [{ list: ['deniedFolders'], value: written }],
    }
  }
  if (access === 'write' && holding.every((f) => f.readOnly)) {
    return denied({ _tag: 'ReadOnlyFolder', path: realPath })
  }
  return allowed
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
 * opens itself: the settings decide both, and nobody is asked. The policy decides which programs
 * start; what they do once started is the business of a sandbox. A part that matches no pattern
 * is undecided, and the rules that would decide it name that part as it is written.
 */
export function checkCommand(policy: Policy, command: string): Decision {
  const refuse = (reason: string) => denied({ _tag: 'CommandNotAllowed' as const, command, reason })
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
    const deniedBy = deny.find((p) => matches(p, segment))
    if (deniedBy !== undefined)
      return refuse(`"${segment}" matches the denied pattern "${deniedBy}"`)
  }
  const unmatched = [...new Set(segments.filter((s) => !allow.some((p) => matches(p, s))))]
  if (unmatched.length === 0) return allowed
  return {
    kind: 'ask',
    refusal: {
      _tag: 'CommandNotAllowed',
      command,
      reason: `"${unmatched[0]}" matches no allowed pattern`,
    },
    allow: unmatched.map((value) => ({ list: ['commands', 'allow'], value })),
    deny: unmatched.map((value) => ({ list: ['commands', 'deny'], value })),
  }
}

/** Shell-quotes an argument, so that a Local server's command line reads as the shell would. */
const quote = (arg: string) =>
  /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`

/** The command line of a Local server, as the command policy checks it. */
export const commandLine = (server: LocalServerConfig): string =>
  [server.command, ...server.args].map(quote).join(' ')

const commandReason = (r: PolicyRefusal) => (r._tag === 'CommandNotAllowed' ? r.reason : 'refused')

/** Whether the policy lets the machine run a Local server whose configuration Wica holds. */
export function checkLocalServer(policy: Policy, server: LocalServerConfig): Decision {
  const refusal = (reason: string): PolicyRefusal => ({
    _tag: 'LocalServerNotAllowed',
    name: server.name,
    reason,
  })
  if (policy.deniedLocalServers.includes(server.name))
    return denied(refusal('its name is in deniedLocalServers'))
  const command = checkCommand(policy, commandLine(server))
  if (command.kind === 'deny') return denied(refusal(commandReason(command.refusal)))
  const named = policy.localServers.some((n) => n === '*' || n === server.name)
  if (named && command.kind === 'allow') return allowed
  const reason =
    !named || command.kind !== 'ask'
      ? 'its name is not in localServers'
      : commandReason(command.refusal)
  return {
    kind: 'ask',
    refusal: refusal(reason),
    allow: [
      ...(named ? [] : [{ list: ['localServers'], value: server.name }]),
      ...(command.kind === 'ask' ? command.allow : []),
    ],
    deny: [{ list: ['deniedLocalServers'], value: server.name }],
  }
}

/**
 * Whether the policy lets the machine pass on to Wica the tools the program named `name` lends it
 * (ADR 0053). No program is allowed unless the settings name it.
 */
export function checkProgram(policy: Policy, name: string): Decision {
  const refusal = (reason: string): PolicyRefusal => ({ _tag: 'ProgramNotAllowed', name, reason })
  if (policy.deniedPrograms.includes(name)) return denied(refusal('its name is in deniedPrograms'))
  if (policy.programs.includes(name)) return allowed
  return {
    kind: 'ask',
    refusal: refusal('its name is not in programs'),
    allow: [{ list: ['programs'], value: name }],
    deny: [{ list: ['deniedPrograms'], value: name }],
  }
}

export const needsConfirmation = (policy: Policy, action: ConfirmableAction): boolean =>
  policy.confirm.includes(action)

const DESTINATION =
  /^(?:(https?):\/\/)?(\[[^\]]+\](?:\/\d{1,3})?|[^:/[\]\s]+(?:\/\d{1,3})?)(?::(\d{1,5}))?\/?$/i

/** The destination `written` names, or `null` when it names none. */
export function parseDestination(written: string): Destination | null {
  const match = DESTINATION.exec(written.trim())
  if (match === null) return null
  const [, scheme, host = '', port] = match
  const range = parseRange(host)
  const name = host.toLowerCase()
  if (range === null && !/^(\*\.)?[a-z0-9_-]+(\.[a-z0-9_-]+)*\.?$/.test(name)) return null
  const portNumber = port === undefined ? null : Number(port)
  if (portNumber !== null && (portNumber < 1 || portNumber > 65535)) return null
  return {
    written,
    scheme: scheme === undefined ? null : (scheme.toLowerCase() as 'http' | 'https'),
    host:
      range === null ? { kind: 'name', name: name.replace(/\.$/, '') } : { kind: 'range', range },
    port: portNumber,
  }
}

const defaultPort = (scheme: string) => (scheme === 'https' ? 443 : 80)

/**
 * Whether `rule` holds the request to `url`, whose name resolved to `addresses`. A rule on
 * addresses holds when `some` of them is in its range for a deny rule, and every one for an
 * allow rule, so that an address the request may reach never escapes a deny rule.
 */
function holds(rule: Destination, url: URL, addresses: readonly Address[], some: boolean): boolean {
  const scheme = url.protocol.slice(0, -1)
  if (rule.scheme !== null && rule.scheme !== scheme) return false
  const port = url.port === '' ? defaultPort(scheme) : Number(url.port)
  if (rule.port !== null && rule.port !== port) return false
  const host = rule.host
  if (host.kind === 'range') {
    const inRule = (a: Address) => inRange(a, host.range)
    return some ? addresses.some(inRule) : addresses.length > 0 && addresses.every(inRule)
  }
  const name = url.hostname.toLowerCase().replace(/\.$/, '')
  return host.name.startsWith('*.') ? name.endsWith(host.name.slice(1)) : name === host.name
}

/**
 * Whether the policy lets the machine forward a request to `url`, whose host resolved to
 * `addresses` (ADR 0047). The decision rests on those addresses, which the request must then use,
 * so a name cannot lead somewhere its rule does not allow. A link-local address, or another where
 * cloud providers serve a virtual machine's metadata, is never allowed.
 */
export function checkDestination(
  policy: Policy,
  url: URL,
  addresses: readonly Address[],
): Decision {
  const refuse = (reason: string) =>
    denied({ _tag: 'DestinationNotAllowed', url: url.href, reason })
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return refuse('a machine forwards HTTP requests only')
  if (addresses.length === 0) return refuse('its name resolves to no address')
  if (addresses.some(isMetadataAddress))
    return refuse('it resolves to a link-local or cloud metadata address')
  const deniedBy = policy.destinations.deny.find((d) => holds(d, url, addresses, true))
  if (deniedBy) return refuse(`it matches the denied destination "${deniedBy.written}"`)
  if (policy.destinations.allow.some((d) => holds(d, url, addresses, false))) return allowed
  const scheme = url.protocol.slice(0, -1)
  const written = `${scheme}://${url.hostname}:${url.port === '' ? defaultPort(scheme) : url.port}`
  return {
    kind: 'ask',
    refusal: {
      _tag: 'DestinationNotAllowed',
      url: url.href,
      reason: 'it matches no allowed destination',
    },
    allow: [{ list: ['destinations', 'allow'], value: written }],
    deny: [{ list: ['destinations', 'deny'], value: written }],
  }
}
