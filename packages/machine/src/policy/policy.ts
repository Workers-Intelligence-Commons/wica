// The machine's local policy, which the person writes in settings.json and Wica cannot widen:
// every request from Wica goes through these decisions, and nothing Wica sends changes them.
// The decisions are pure: callers resolve real paths and names before asking.
//
// Each decision allows, denies, or finds that the settings decide nothing, and then names the
// rule that would allow the request and the one that would deny it, which the machine writes
// when its person answers "always" (ADR 0048). A rule that denies wins over one that allows.

import { isAbsolute, relative, sep } from 'node:path'
import type { LocalServerConfig } from '@workers-intelligence-commons/wica-core/protocol'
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

/** Which applications of this computer agents may use, by hand and eye (ADR 0095). */
export type ComputerUse = {
  readonly use: 'none' | 'apps' | 'all'
  /**
   * The applications of `apps`, as the system names a program: an absolute path, or on macOS a
   * bundle identifier. The settings keep them while `use` is another.
   */
  readonly apps: readonly string[]
}

export type Policy = {
  /** The folders the machine exposes, as absolute real paths. */
  readonly folders: readonly Folder[]
  /** Paths the machine never exposes, as absolute real paths, even inside an exposed folder. */
  readonly deniedFolders: readonly string[]
  /** The account under which the machine runs any command; `null` runs none. */
  readonly shell: string | null
  readonly confirm: readonly ConfirmableAction[]
  /** Names of the Local servers the machine runs, or `*` for all, where commands run. */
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
  readonly computer: ComputerUse
}

/** The policy of a machine without settings: it exposes nothing and runs nothing. */
export const closedPolicy: Policy = {
  folders: [],
  deniedFolders: [],
  shell: null,
  confirm: [],
  localServers: [],
  deniedLocalServers: [],
  programs: [],
  deniedPrograms: [],
  destinations: { allow: [], deny: [] },
  computer: { use: 'none', apps: [] },
}

export type PolicyRefusal =
  /** `open`: the folders the settings do open. */
  | {
      readonly _tag: 'OutsideFolders'
      readonly path: string
      readonly open: readonly string[]
    }
  | { readonly _tag: 'DeniedFolder'; readonly path: string }
  | { readonly _tag: 'ReadOnlyFolder'; readonly path: string }
  | { readonly _tag: 'CommandNotAllowed'; readonly command: string; readonly reason: string }
  | { readonly _tag: 'LocalServerNotAllowed'; readonly name: string; readonly reason: string }
  | { readonly _tag: 'ProgramNotAllowed'; readonly name: string; readonly reason: string }
  | { readonly _tag: 'ComputerNotAllowed'; readonly reason: string }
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
      refusal: { _tag: 'OutsideFolders', path: realPath, open: policy.folders.map((f) => f.path) },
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

/**
 * Whether `written`, an account as the settings name it, is `running`. Windows compares names
 * without their case, and a name without its computer or domain means the account of that name.
 */
export function sameAccount(
  written: string,
  running: string,
  platform: string = process.platform,
): boolean {
  if (platform !== 'win32') return written === running
  const [asked, actual] = [written.toLowerCase(), running.toLowerCase()]
  return asked === actual || (!asked.includes('\\') && asked === actual.split('\\').at(-1))
}

/**
 * Whether the policy lets this machine run commands, whatever they are: only when `account`, the
 * account its program runs under, is the one the settings name. A command then has all the rights
 * of that account, and nothing here reads it. Nobody is asked: the settings alone open the shell.
 */
export function checkCommand(policy: Policy, command: string, account: string | null): Decision {
  const refuse = (reason: string) => denied({ _tag: 'CommandNotAllowed', command, reason })
  if (policy.shell === null) return refuse('its settings name no account in "shell"')
  if (account === null) return refuse('the system does not say which account it runs under')
  if (!sameAccount(policy.shell, account))
    return refuse(`it runs under the account ${account}, and its settings name another in "shell"`)
  return allowed
}

/** Shell-quotes an argument, so that a Local server's command line reads as the shell would. */
const quote = (arg: string) =>
  /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`

/** The command line of a Local server, as the shell would read it. */
export const commandLine = (server: LocalServerConfig): string =>
  [server.command, ...server.args].map(quote).join(' ')

const commandReason = (r: PolicyRefusal) => (r._tag === 'CommandNotAllowed' ? r.reason : 'refused')

/**
 * Whether the policy lets the machine run a Local server whose configuration Wica holds. Its
 * command line comes from Wica, so it runs only where any command may.
 */
export function checkLocalServer(
  policy: Policy,
  server: LocalServerConfig,
  account: string | null,
): Decision {
  const refusal = (reason: string): PolicyRefusal => ({
    _tag: 'LocalServerNotAllowed',
    name: server.name,
    reason,
  })
  if (policy.deniedLocalServers.includes(server.name))
    return denied(refusal('its name is in deniedLocalServers'))
  const command = checkCommand(policy, commandLine(server), account)
  if (command.kind === 'deny') return denied(refusal(commandReason(command.refusal)))
  if (policy.localServers.some((n) => n === '*' || n === server.name)) return allowed
  return {
    kind: 'ask',
    refusal: refusal('its name is not in localServers'),
    allow: [{ list: ['localServers'], value: server.name }],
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

/** Whether the policy lets agents use the applications of this computer (ADR 0095). */
export function checkComputer({ computer }: Policy): Decision {
  if (computer.use === 'none')
    return denied({ _tag: 'ComputerNotAllowed', reason: 'its person has not turned it on' })
  if (computer.use === 'apps' && computer.apps.length === 0)
    return denied({
      _tag: 'ComputerNotAllowed',
      reason: 'its person has chosen no application yet',
    })
  return allowed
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
