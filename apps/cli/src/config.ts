// The command line's settings: its arguments, and for the local hub a few environment variables,
// read once at start. A malformed one stops the command with a message naming it.

import { fileURLToPath } from 'node:url'
import { type DefaultModelOptions } from '@workers-intelligence-commons/wica-hub/platform/models'
import { smtpSetting } from '@workers-intelligence-commons/wica-hub/platform/settings'
import type { SmtpOptions } from '@workers-intelligence-commons/wica-hub/platform/smtp'
import { defaultSuite, type Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { slhDsaSuite } from '@workers-intelligence-commons/wica-machine/suites/node'

/** Every suite this runtime knows; one it cannot run answers that it is unavailable. */
export const SUITES: readonly Suite[] = [defaultSuite, slhDsaSuite]

/** The name a hub shows the person when the command line asks to sign in. */
export const CLIENT_NAME = 'Wica command line'

export type Command =
  | { readonly name: 'start'; readonly port: number; readonly browser: boolean }
  | { readonly name: 'acp'; readonly hub: string | null }
  | { readonly name: 'login'; readonly hub: string }
  | {
      readonly name: 'pair'
      readonly hub: string
      readonly machineName: string | null
      readonly browser: boolean
    }
  | { readonly name: 'machine' }
  | { readonly name: 'help' }

export const USAGE = `Usage: wica [command]

  wica [start] [--port <port>] [--no-browser]
      Runs the local hub and this machine, and opens the interface in the browser.
  wica acp [--hub <address>]
      Serves the Agent Client Protocol to the editor that starts it, over the local hub
      or the remote hub at <address>.
  wica login <address>
      Signs the command line in to a remote hub, for wica acp --hub.
  wica pair <address> [--name <name>] [--no-browser]
      Pairs this machine with a remote hub.
  wica machine
      Connects this machine to the remote hub it paired with.

The local hub reads WICA_MODEL_URL, WICA_MODEL and WICA_API_KEY for its model,
WICA_MACHINE_SUITE for the suite of new machine keys, WICA_WEB for the folder
of the interface's web build, and for email notifications WICA_SMTP_HOST,
WICA_SMTP_PORT, WICA_SMTP_SECURITY, WICA_SMTP_USER, WICA_SMTP_PASSWORD and
WICA_EMAIL_FROM.`

export class UsageError extends Error {}

const hubAddress = (value: string | undefined) => {
  if (value === undefined) throw new UsageError('a hub address is missing')
  try {
    const url = new URL(value)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin
  } catch {
    // Falls through to the error below.
  }
  throw new UsageError(`${value} is not the address of a hub`)
}

/** The command the arguments name. */
export function readCommand(args: readonly string[]): Command {
  const [first, ...rest] = args
  const name = first === undefined || first.startsWith('--') ? 'start' : first
  const options = first === undefined || first.startsWith('--') ? args : rest
  const flag = (flagName: string) => options.includes(flagName)
  const value = (flagName: string) => {
    const at = options.indexOf(flagName)
    if (at === -1) return undefined
    const found = options[at + 1]
    if (found === undefined) throw new UsageError(`${flagName} needs a value`)
    return found
  }
  const positional = options.find(
    (o, i) => !o.startsWith('--') && !options[i - 1]?.startsWith('--'),
  )
  switch (name) {
    case 'start': {
      const port = Number(value('--port') ?? 0)
      if (!Number.isInteger(port) || port < 0 || port > 65_535)
        throw new UsageError('--port must be a port number')
      return { name, port, browser: !flag('--no-browser') }
    }
    case 'acp': {
      const hub = value('--hub')
      return { name, hub: hub === undefined ? null : hubAddress(hub) }
    }
    case 'login':
      return { name, hub: hubAddress(positional) }
    case 'pair':
      return {
        name,
        hub: hubAddress(positional),
        machineName: value('--name') ?? null,
        browser: !flag('--no-browser'),
      }
    case 'machine':
      return { name }
    case 'help':
    case '--help':
      return { name: 'help' }
    default:
      throw new UsageError(`there is no command ${name}`)
  }
}

export type LocalHubSettings = {
  /** Absent, agents tell the person that no model is configured. */
  readonly model: DefaultModelOptions | null
  readonly suite: Suite
  readonly web: string
  /** The SMTP server of email notifications; absent, the hub sends no email. */
  readonly smtp: SmtpOptions | null
}

export function readLocalHubSettings(
  env: Readonly<Record<string, string | undefined>>,
): LocalHubSettings {
  const baseUrl = env.WICA_MODEL_URL
  const model = env.WICA_MODEL
  if (Boolean(baseUrl) !== Boolean(model))
    throw new UsageError('WICA_MODEL_URL and WICA_MODEL are set together or not at all')
  const suiteId = env.WICA_MACHINE_SUITE || defaultSuite.id
  const suite = SUITES.find((s) => s.id === suiteId)
  if (suite === undefined)
    throw new UsageError(`WICA_MACHINE_SUITE names no known suite: ${suiteId}`)
  const apiKey = env.WICA_API_KEY
  let smtp: SmtpOptions | null
  try {
    smtp = smtpSetting(env)
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
  return {
    model: baseUrl && model ? { baseUrl, model, ...(apiKey ? { apiKey } : {}) } : null,
    suite,
    web: env.WICA_WEB || fileURLToPath(new URL('../../web/dist', import.meta.url)),
    smtp,
  }
}
