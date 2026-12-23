// The command line's settings: its arguments, and for the local server a few environment variables,
// read once at start. A malformed one stops the command with one line naming it.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { DefaultModelOptions } from '@workers-intelligence-commons/wica/platform/models'
import type {
  ConnectorClients,
  ModelWays,
} from '@workers-intelligence-commons/wica/platform/settings'
import {
  defaultChoiceSetting,
  defaultModelSetting,
  connectorClientsSetting,
  modelWaysSetting,
  smtpSetting,
} from '@workers-intelligence-commons/wica/platform/settings'
import type { SmtpOptions } from '@workers-intelligence-commons/wica/platform/smtp'
import { defaultSuite, type Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { slhDsaSuite } from '@workers-intelligence-commons/wica-machine/suites/node'
import { embedded, type EmbeddedFiles } from './embedded.ts'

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

/** Every suite this runtime knows; one it cannot run answers that it is unavailable. */
export const SUITES: readonly Suite[] = [defaultSuite, slhDsaSuite]

export type CommandName = 'start' | 'acp' | 'login' | 'pair' | 'machine'

export type Command =
  | { readonly name: 'start'; readonly port: number; readonly browser: boolean }
  | { readonly name: 'acp'; readonly wica: string | null }
  | { readonly name: 'login'; readonly wica: string; readonly browser: boolean }
  | {
      readonly name: 'pair'
      readonly wica: string
      readonly machineName: string | null
      readonly browser: boolean
    }
  | { readonly name: 'machine' }
  /** The help of every command, or of one. */
  | { readonly name: 'help'; readonly of: CommandName | null }
  | { readonly name: 'version' }

const SETTINGS_FILE = `This machine offers Wica what ~/.config/wica/settings.json allows
(or $XDG_CONFIG_HOME/wica/settings.json). About a request the file neither allows
nor denies, the machine asks you on its terminal: accept this time, always accept,
refuse this time, or always refuse. An "always" answer adds its rule to the file.
With no terminal to ask on, the machine refuses.
The file holds the "folders" it exposes and the "deniedFolders" it never does, the
"localServers" it runs and the "deniedLocalServers" it never does, the "programs"
whose tools it passes on to Wica, such as the editor of wica acp by the name it
gives, and the "deniedPrograms" whose tools it never does, the "destinations" it
sends HTTP requests to for Wica, and the actions it asks you to "confirm". No
agent reads or writes Wica's own files, whatever folders you expose.
Commands and Local servers run only when "shell" names the account this machine
runs under, and are refused otherwise, without asking. They then have all the
rights of that account, Wica's own files included.
For example:
  {"folders": ["~/projects"], "shell": "ada",
   "destinations": {"allow": ["api.example.com"]}, "confirm": ["write"]}`

/** The help of each command, which `wica help <command>` and `wica <command> --help` print. */
export const COMMAND_HELP: Record<CommandName, string> = {
  start: `Usage: wica [start] [--port <port>] [--no-browser]

Runs the local server on this computer, connects this computer to it as a machine,
and opens the interface in the browser, signed in. It runs until you press Ctrl-C.
A second wica start while one runs prints its address and opens it again.

  --port <port>   the port of the local server on 127.0.0.1; by default a free one
  --no-browser    prints the address to open instead of opening it

The local server reads WICA_MODEL_URL, WICA_MODEL and WICA_API_KEY for its model,
WICA_DEFAULT_MODEL and WICA_DEFAULT_REASONING for the model a Wicamarade uses
when neither it nor you set one,
WICA_MACHINE_SUITE for the suite of new machine keys, WICA_WEB for the folder
of the interface's web build, and for email notifications WICA_SMTP_HOST,
WICA_SMTP_PORT, WICA_SMTP_SECURITY, WICA_SMTP_USER, WICA_SMTP_PASSWORD and
WICA_EMAIL_FROM. Two ways to the providers stay off until you set them to true:
WICA_OFFER_CHATGPT_PLAN offers your ChatGPT plan, which OpenAI opens to
open-source applications that run on their user's computer, and
WICA_OFFER_OPENCODE_GO offers OpenCode Go, which its terms open to coding agents
that a person runs for their own use, not for others. A service that accepts only a
client registered with it shows in Connectors once you set its client, one pair per
vendor: WICA_CONNECTOR_GOOGLE_CLIENT_ID and WICA_CONNECTOR_GOOGLE_CLIENT_SECRET for
the whole Google Workspace suite, and the same with GITHUB or ASANA. Register Wica with
the vendor first, with the return address http://127.0.0.1:<port>/api/connectors/callback
(the port is the one --port gives).

${SETTINGS_FILE}`,
  acp: `Usage: wica acp [--server <address>]

Serves the Agent Client Protocol to the editor that starts it, on standard input
and output. Without --server it uses the local server, and starts one when none
runs. With --server it uses the remote server at <address>, which wica login
signed the command line in to.

  --server <address>   a remote server, such as https://wica.example`,
  login: `Usage: wica login <address> [--no-browser]

Signs the command line in to the remote server at <address>, such as
https://wica.example, so that wica acp --server reaches it. It opens the server
in the browser, where you allow the command line.

  --no-browser   for a computer without a browser, or over SSH: open the address
                 it prints in any browser, allow the command line, and paste
                 the code the page shows back here

Without an answer within 10 minutes, the sign-in stops.`,
  pair: `Usage: wica pair <address> [--name <name>] [--no-browser]

Pairs this computer, as a machine, with the remote server at <address>, so that
its Wicamarades run tools here. You approve the code it prints on the server,
within 10 minutes. Then run wica machine to connect it.

  --name <name>   the machine's name on the server; by default this computer's name
  --no-browser    prints the code and the address instead of opening the browser

${SETTINGS_FILE}`,
  machine: `Usage: wica machine

Connects this computer to the remote server it paired with (wica pair), and keeps
it connected until you press Ctrl-C. Only one wica machine runs at a time.

${SETTINGS_FILE}`,
}

export const USAGE = `Usage: wica [command] [options]

  wica [start]            runs the local server and this machine, and opens the interface
  wica acp                serves an editor through the Agent Client Protocol
  wica login <address>    signs the command line in to a remote server
  wica pair <address>     pairs this computer with a remote server, as a machine
  wica machine            connects this computer to the server it paired with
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

const COMMANDS: readonly CommandName[] = ['start', 'acp', 'login', 'pair', 'machine']
const isCommand = (name: string): name is CommandName =>
  (COMMANDS as readonly string[]).includes(name)

/** What each command accepts: flags with a value, flags without one, and its positionals. */
const OPTIONS: Record<
  CommandName,
  { values: readonly string[]; flags: readonly string[]; positionals: readonly string[] }
> = {
  start: { values: ['--port'], flags: ['--no-browser'], positionals: [] },
  acp: { values: ['--server'], flags: [], positionals: [] },
  login: { values: [], flags: ['--no-browser'], positionals: ['address'] },
  pair: { values: ['--name'], flags: ['--no-browser'], positionals: ['address'] },
  machine: { values: [], flags: [], positionals: [] },
}

/** A server's address as its origin, or a usage error that says how to write it. */
const wicaAddress = (value: string | undefined, command: CommandName) => {
  if (value === undefined)
    throw new UsageError(
      `wica ${command} needs the address of a server, such as https://wica.example.`,
      command,
    )
  try {
    const url = new URL(value)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
  } catch {
    // Falls through to the error below.
  }
  const hint = /^[\w.-]+(:\d+)?(\/.*)?$/.test(value) ? `, such as https://${value}` : ''
  throw new UsageError(
    `${value} is not the address of a server: write it with http:// or https://${hint}.`,
    command,
  )
}

type Parsed = {
  readonly values: ReadonlyMap<string, string>
  readonly flags: ReadonlySet<string>
  readonly positionals: readonly string[]
}

/** The options of `command` in `args`, refusing any it does not take. */
function parseOptions(command: CommandName, args: readonly string[]): Parsed {
  const spec = OPTIONS[command]
  const values = new Map<string, string>()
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
        values.set(name, value)
      } else if (spec.flags.includes(name) && equals === -1) {
        flags.add(name)
      } else {
        throw new UsageError(`wica ${command} has no option ${name}.`, command)
      }
    } else positionals.push(arg)
  }
  if (positionals.length > spec.positionals.length) {
    const extra = positionals[spec.positionals.length] as string
    throw new UsageError(`wica ${command} takes no argument ${extra}.`, command)
  }
  return { values, flags, positionals }
}

/** The command the arguments name. */
export function readCommand(args: readonly string[]): Command {
  const [first, ...rest] = args
  if (first === '--version' || first === '-V') {
    if (rest.length > 0) throw new UsageError(`--version takes no argument ${rest[0]}.`)
    return { name: 'version' }
  }
  if (first === 'help' || first === '-h' || first === '--help') {
    const [of, ...more] = rest
    if (of === undefined) return { name: 'help', of: null }
    if (!isCommand(of)) throw new UsageError(`there is no command ${of}.`)
    if (more.length > 0) throw new UsageError(`wica help takes one command, not ${more[0]}.`)
    return { name: 'help', of }
  }
  // Without a command, or with options only, the command is `start`.
  const named = first !== undefined && !first.startsWith('-')
  const name = named ? first : 'start'
  if (!isCommand(name)) throw new UsageError(`there is no command ${name}.`)
  const options = named ? rest : args
  // Help wins over everything else, so that asking for it never runs the command.
  if (options.some((o) => o === '-h' || o === '--help')) return { name: 'help', of: name }
  if (options.includes('--version')) return { name: 'version' }
  const parsed = parseOptions(name, options)
  const browser = !parsed.flags.has('--no-browser')
  switch (name) {
    case 'start': {
      const written = parsed.values.get('--port') ?? '0'
      const port = Number(written)
      if (!/^\d+$/.test(written) || port > 65_535)
        throw new UsageError(`--port takes a port number from 0 to 65535, not ${written}.`, name)
      return { name, port, browser }
    }
    case 'acp': {
      const wica = parsed.values.get('--server')
      return { name, wica: wica === undefined ? null : wicaAddress(wica, name) }
    }
    case 'login':
      return { name, wica: wicaAddress(parsed.positionals[0], name), browser }
    case 'pair':
      return {
        name,
        wica: wicaAddress(parsed.positionals[0], name),
        machineName: parsed.values.get('--name') ?? null,
        browser,
      }
    case 'machine':
      return { name }
  }
}

export type LocalServerSettings = {
  /** The instance's own model, which the instance's access reaches; `null` for none. */
  readonly model: DefaultModelOptions | null
  /** The model the instance uses by default (ADR 0065); `null` when it sets none. */
  readonly defaultChoice: ReturnType<typeof defaultChoiceSetting>
  readonly suite: Suite
  /** The folder of the interface's web build, or the build a compiled `wica` carries. */
  readonly web: string | EmbeddedFiles
  /** The SMTP server of email notifications; absent, Wica sends no email. */
  readonly smtp: SmtpOptions | null
  /** The ways to the providers the person turned on (ADR 0050); none unless set. */
  readonly modelWays: ModelWays
  /** The clients registered with the vendors of Connectors, which turn their services on. */
  readonly connectorClients: ConnectorClients
}

export function readLocalServerSettings(
  env: Readonly<Record<string, string | undefined>>,
): LocalServerSettings {
  const suiteId = env.WICA_MACHINE_SUITE || defaultSuite.id
  const suite = SUITES.find((s) => s.id === suiteId)
  if (suite === undefined)
    throw new UsageError(
      `WICA_MACHINE_SUITE names no known suite: ${suiteId}. The suites are ${SUITES.map((s) => s.id).join(', ')}.`,
      'start',
    )
  let smtp: SmtpOptions | null
  let model: DefaultModelOptions | null
  let defaultChoice: ReturnType<typeof defaultChoiceSetting>
  let modelWays: ModelWays
  let connectorClients: ConnectorClients
  try {
    smtp = smtpSetting(env)
    model = defaultModelSetting(env)
    defaultChoice = defaultChoiceSetting(env)
    modelWays = modelWaysSetting(env)
    connectorClients = connectorClientsSetting(env)
  } catch (error) {
    throw new UsageError(`${(error as Error).message}.`, 'start')
  }
  return {
    model,
    defaultChoice,
    suite,
    web:
      env.WICA_WEB ||
      (embedded !== null && Object.keys(embedded.web).length > 0
        ? embedded.web
        : fileURLToPath(new URL('../../web/dist', import.meta.url))),
    smtp,
    modelWays,
    connectorClients,
  }
}
