// The arguments of the command line. A malformed one stops the command with one line naming it.

import { readFileSync } from 'node:fs'
import { writtenAddress } from '@workers-intelligence-commons/wica-machine/programs'
import { say } from './language/language.ts'

/** Set by scripts/build.ts in a compiled `wica`, from the same field the sources read. */
declare const WICA_VERSION: string | undefined

/** The version `wica --version` prints: the "version" of the repository's package.json. */
export const VERSION: string =
  typeof WICA_VERSION === 'string'
    ? WICA_VERSION
    : (
        JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
          version: string
        }
      ).version

export type CommandName = 'pair' | 'machine' | 'status' | 'folders' | 'startup' | 'login' | 'acp'

/** A folder agents may open here, and whether they may change it. */
export type OpenedFolder = { readonly path: string; readonly write: boolean }

export type Command =
  /** The screens, where everything below is done too. */
  | { readonly name: 'screens' }
  | {
      readonly name: 'pair'
      readonly address: string
      readonly machineName: string | null
      readonly folders: readonly OpenedFolder[]
      readonly startup: boolean
      readonly browser: boolean
    }
  | { readonly name: 'machine' }
  | { readonly name: 'status'; readonly json: boolean }
  | {
      readonly name: 'folders'
      readonly change:
        | null
        | ({ readonly do: 'add' } & OpenedFolder)
        | { readonly do: 'remove'; readonly path: string }
    }
  /** `on` is `null` to say whether it starts with the computer. */
  | { readonly name: 'startup'; readonly on: boolean | null }
  | { readonly name: 'login'; readonly address: string; readonly browser: boolean }
  | { readonly name: 'acp'; readonly address: string | null }
  /** The help of every command, or of one. */
  | { readonly name: 'help'; readonly of: CommandName | null }
  | { readonly name: 'version' }

/** A mistake in the arguments: one line, and the help that shows the right ones. */
export class UsageError extends Error {
  /** The command whose help to point to, or `null` for the list of commands. */
  readonly command: CommandName | null

  constructor(message: string, command: CommandName | null = null) {
    super(message)
    this.command = command
  }
}

/** The line a usage error prints. */
export const usageLine = (error: UsageError) =>
  error.command
    ? say('commands', 'mistakeOf', { what: error.message, command: error.command })
    : say('commands', 'mistake', { what: error.message })

const isCommand = (name: string): name is CommandName => Object.hasOwn(OPTIONS, name)

/** What each command accepts: flags with a value, flags without one, and how many positionals. */
const OPTIONS: Record<
  CommandName,
  { values: readonly string[]; flags: readonly string[]; positionals: number }
> = {
  pair: {
    values: ['--name', '--folder', '--write-folder'],
    flags: ['--startup', '--no-browser'],
    positionals: 1,
  },
  machine: { values: [], flags: [], positionals: 0 },
  status: { values: [], flags: ['--json'], positionals: 0 },
  folders: { values: [], flags: ['--write'], positionals: 2 },
  startup: { values: [], flags: [], positionals: 1 },
  login: { values: [], flags: ['--no-browser'], positionals: 1 },
  acp: { values: ['--server'], flags: [], positionals: 0 },
}

/** The address of a Wica as written, or a usage error that says how to write it. */
const wicaAddress = (value: string | undefined, command: CommandName) => {
  if (value === undefined)
    throw new UsageError(say('commands', 'needsAddress', { command }), command)
  const url = writtenAddress(value)
  if (url === null) throw new UsageError(say('commands', 'notAnAddress', { value }), command)
  return url.href.replace(/\/$/, '')
}

type Parsed = {
  /** Each option with a value, in the order written. */
  readonly values: readonly (readonly [string, string])[]
  readonly flags: ReadonlySet<string>
  readonly positionals: readonly string[]
}

/** The options of `command` in `args`, refusing any it does not take. */
function parseOptions(command: CommandName, args: readonly string[]): Parsed {
  const spec = OPTIONS[command]
  const values: [string, string][] = []
  const flags = new Set<string>()
  const positionals: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string
    if (arg.startsWith('-') && arg !== '-') {
      const equals = arg.indexOf('=')
      const name = equals === -1 ? arg : arg.slice(0, equals)
      if (spec.values.includes(name)) {
        const value = equals === -1 ? args[++i] : arg.slice(equals + 1)
        if (value === undefined || (equals === -1 && value.startsWith('--')))
          throw new UsageError(say('commands', 'needsValue', { option: name }), command)
        values.push([name, value])
      } else if (spec.flags.includes(name) && equals === -1) {
        flags.add(name)
      } else {
        throw new UsageError(say('commands', 'noOptionOf', { command, option: name }), command)
      }
    } else positionals.push(arg)
  }
  if (positionals.length > spec.positionals)
    throw new UsageError(
      say('commands', 'noArgument', { command, argument: positionals[spec.positionals] ?? '' }),
      command,
    )
  return { values, flags, positionals }
}

function foldersCommand({ positionals, flags }: Parsed): Command {
  const [verb, path] = positionals
  if (verb === undefined) return { name: 'folders', change: null }
  if (verb !== 'add' && verb !== 'remove')
    throw new UsageError(say('commands', 'addOrRemove', { word: verb }), 'folders')
  if (path === undefined) throw new UsageError(say('commands', 'needsPath', { verb }), 'folders')
  return {
    name: 'folders',
    change:
      verb === 'add' ? { do: 'add', path, write: flags.has('--write') } : { do: 'remove', path },
  }
}

/** The command the arguments name. */
export function readCommand(args: readonly string[]): Command {
  const [first, ...options] = args
  if (first === undefined) return { name: 'screens' }
  if (first === '--version' || first === '-V') {
    if (options.length > 0)
      throw new UsageError(say('commands', 'versionAlone', { argument: options[0] ?? '' }))
    return { name: 'version' }
  }
  if (first === 'help' || first === '-h' || first === '--help') {
    const [of, ...more] = options
    if (of === undefined) return { name: 'help', of: null }
    if (!isCommand(of)) throw new UsageError(say('commands', 'noCommand', { command: of }))
    if (more.length > 0) throw new UsageError(say('commands', 'helpOne', { word: more[0] ?? '' }))
    return { name: 'help', of }
  }
  if (!isCommand(first))
    throw new UsageError(
      first.startsWith('-')
        ? say('commands', 'noOption', { option: first })
        : say('commands', 'noCommand', { command: first }),
    )
  const name = first
  // Help wins over everything else, so that asking for it never runs the command.
  if (options.some((o) => o === '-h' || o === '--help')) return { name: 'help', of: name }
  if (options.includes('--version')) return { name: 'version' }
  const parsed = parseOptions(name, options)
  const { flags, positionals } = parsed
  const value = (option: string) => parsed.values.findLast(([it]) => it === option)?.[1]
  switch (name) {
    case 'pair':
      return {
        name,
        address: wicaAddress(positionals[0], name),
        machineName: value('--name') ?? null,
        folders: parsed.values.flatMap(([option, path]) =>
          option === '--name' ? [] : [{ path, write: option === '--write-folder' }],
        ),
        startup: flags.has('--startup'),
        browser: !flags.has('--no-browser'),
      }
    case 'machine':
      return { name }
    case 'status':
      return { name, json: flags.has('--json') }
    case 'folders':
      return foldersCommand(parsed)
    case 'startup': {
      const [on] = positionals
      if (on !== undefined && on !== 'on' && on !== 'off')
        throw new UsageError(say('commands', 'onOrOff', { word: on }), name)
      return { name, on: on === undefined ? null : on === 'on' }
    }
    case 'login':
      return {
        name,
        address: wicaAddress(positionals[0], name),
        browser: !flags.has('--no-browser'),
      }
    case 'acp': {
      const address = value('--server')
      return { name, address: address === undefined ? null : wicaAddress(address, name) }
    }
  }
}
