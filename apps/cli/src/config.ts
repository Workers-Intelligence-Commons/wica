// The arguments of the command line. A malformed one stops the command with one line naming it.

import { readFileSync } from 'node:fs'
import { writtenAddress } from '@workers-intelligence-commons/wica-machine/programs'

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

const SETTINGS_FILE = `Wica reaches here only what ~/.config/wica/settings.json allows (or
$XDG_CONFIG_HOME/wica/settings.json), which wica folders changes for you. About a
request the file neither allows nor denies, wica machine asks on its terminal, and
your "always" answers are added to the file. With no terminal to ask on, as when it
started with the computer, it refuses.
Beside "folders", the file holds the "deniedFolders" never opened, the
"localServers" it runs and the "deniedLocalServers" it never does, the "programs"
whose tools it passes on to Wica, such as the editor of wica acp by the name it
gives, and the "deniedPrograms" whose tools it never does, the "destinations" it
sends HTTP requests to for Wica, and the actions it asks you to "confirm". No
agent reads or writes Wica's own files, whatever folders you open.
Commands and Local servers run only when "shell" names the account wica runs
under, and are refused otherwise, without asking. They then have all the rights of
that account, Wica's own files included.
For example:
  {"folders": ["~/projects"], "shell": "ada",
   "destinations": {"allow": ["api.example.com"]}, "confirm": ["write"]}`

/** The help of each command, which `wica help <command>` and `wica <command> --help` print. */
export const COMMAND_HELP: Record<CommandName, string> = {
  pair: `Usage: wica pair <address> [--name <name>] [--folder <path>]...
                 [--write-folder <path>]... [--startup] [--no-browser]

Makes this computer one of the machines of the Wica at <address>, so that its
Wicamarades work here. You approve the code it prints in that Wica, within
10 minutes. Then run wica machine to connect it, unless you gave --startup.

  --name <name>           its name in Wica; by default this computer's name
  --folder <path>         a folder Wicamarades may read; repeat it for others
  --write-folder <path>   a folder they may also change
  --startup               connects it now, and each time the computer starts
  --no-browser            prints the code and the address instead of opening the
                          browser

${SETTINGS_FILE}`,
  machine: `Usage: wica machine

Connects this computer to the Wica it is paired with, and keeps it connected until
you press Ctrl-C. Only one connection runs at a time. wica startup on keeps it
connected without a terminal.

${SETTINGS_FILE}`,
  status: `Usage: wica status [--json]

Says which Wica this computer is connected to, how the connection stands, whether
it starts with the computer and which folders are open. It exits with 0 when the
computer is connected, and with 1 otherwise.

  --json   prints it as JSON`,
  folders: `Usage: wica folders [add <path> [--write] | remove <path>]

Lists the folders Wicamarades may open on this computer, or changes them. A
running connection takes the change at once.

  --write   lets them change the folder too, not only read it`,
  startup: `Usage: wica startup [on | off]

Connects this computer now and each time it starts, or stops doing so. Without
on or off, it says which of the two holds.`,
  login: `Usage: wica login <address> [--no-browser]

Signs the command line in to the Wica at <address>, so that wica acp reaches it.
It opens Wica in the browser, where you allow the command line.

  --no-browser   for a computer without a browser, or over SSH: open the address
                 it prints in any browser, allow the command line, and paste
                 the code the page shows back here

Without an answer within 10 minutes, the sign-in stops.`,
  acp: `Usage: wica acp [--server <address>]

Serves the Agent Client Protocol to the editor that starts it, on standard input
and output. It uses the Wica at <address>, or without --server the one this
computer is paired with. Sign in to it first, with wica login.

  --server <address>   the address of a Wica, such as https://wica.example`,
}

export const USAGE = `Usage: wica [command] [options]

Connects this computer to a Wica, so that your Wicamarades work here.

  wica                    opens the screens that do all of this, step by step
  wica pair <address>     makes this computer one of the machines of a Wica
  wica machine            connects it, until you press Ctrl-C
  wica startup on|off     connects it each time the computer starts, or not
  wica folders            lists or changes the folders Wicamarades may open
  wica status             says how the connection stands
  wica login <address>    signs the command line in to a Wica, for editors
  wica acp                serves an editor through the Agent Client Protocol
  wica help [<command>]   prints this help, or the help of a command
  wica --version          prints the version

Each command takes -h or --help, which prints its help and runs nothing.

${SETTINGS_FILE}`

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
  `wica: ${error.message} See: wica help${error.command ? ` ${error.command}` : ''}`

const COMMANDS = Object.keys(COMMAND_HELP) as readonly CommandName[]
const isCommand = (name: string): name is CommandName =>
  (COMMANDS as readonly string[]).includes(name)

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
    throw new UsageError(
      `wica ${command} needs the address of a Wica, such as https://wica.example.`,
      command,
    )
  const url = writtenAddress(value)
  if (url === null)
    throw new UsageError(
      `${value} is not the address of a Wica: write one such as https://wica.example.`,
      command,
    )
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
          throw new UsageError(`${name} needs a value.`, command)
        values.push([name, value])
      } else if (spec.flags.includes(name) && equals === -1) {
        flags.add(name)
      } else {
        throw new UsageError(`wica ${command} has no option ${name}.`, command)
      }
    } else positionals.push(arg)
  }
  if (positionals.length > spec.positionals)
    throw new UsageError(
      `wica ${command} takes no argument ${positionals[spec.positionals]}.`,
      command,
    )
  return { values, flags, positionals }
}

function foldersCommand({ positionals, flags }: Parsed): Command {
  const [verb, path] = positionals
  if (verb === undefined) return { name: 'folders', change: null }
  if (verb !== 'add' && verb !== 'remove')
    throw new UsageError(`wica folders takes add or remove, not ${verb}.`, 'folders')
  if (path === undefined)
    throw new UsageError(`wica folders ${verb} needs the path of a folder.`, 'folders')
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
    if (options.length > 0) throw new UsageError(`--version takes no argument ${options[0]}.`)
    return { name: 'version' }
  }
  if (first === 'help' || first === '-h' || first === '--help') {
    const [of, ...more] = options
    if (of === undefined) return { name: 'help', of: null }
    if (!isCommand(of)) throw new UsageError(`there is no command ${of}.`)
    if (more.length > 0) throw new UsageError(`wica help takes one command, not ${more[0]}.`)
    return { name: 'help', of }
  }
  if (!isCommand(first))
    throw new UsageError(
      first.startsWith('-') ? `there is no option ${first}.` : `there is no command ${first}.`,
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
        throw new UsageError(`wica startup takes on or off, not ${on}.`, name)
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
