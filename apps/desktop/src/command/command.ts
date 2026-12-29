// The commands of the application for a terminal and an editor: `wica acp` serves an editor and
// `wica login` signs in to a Wica elsewhere (ADR 0090). It runs beside the application, in a
// process of its own, and never opens the database.

import { attachOverSocket, attachSocketPath } from '@workers-intelligence-commons/wica-machine'
import {
  type Reached,
  reachSignedIn,
  readJson,
  wicaAt,
  withHeaders,
  writtenAddress,
} from '@workers-intelligence-commons/wica-machine/programs'
import { chosenIn } from '../choices.ts'
import { launchEditor, runningLocalServer } from '../engine/local-record.ts'
import type { DesktopPaths } from '../paths.ts'

export type Command =
  | { readonly name: 'acp'; readonly address: string | null }
  | { readonly name: 'login'; readonly address: string; readonly browser: boolean }
  | { readonly name: 'help' | 'version' }

export const USAGE = `Usage: wica [command]

  wica                                    opens the application
  wica acp [--server <address>]           serves the editor that starts it, through
                                          the Agent Client Protocol, with the Wica
                                          of the application or the one given
  wica login <address> [--no-browser]     signs the command line in to a Wica, so
                                          that wica acp reaches it
  wica help                               prints this help
  wica --version                          prints the version`

const mistake = (what: string) => ({ mistake: `wica: ${what} See: wica help` })

/** The command `args` ask for; `null` to open the application, or the mistake in them. */
export function readCommand(
  args: readonly string[],
): Command | null | { readonly mistake: string } {
  const [first, ...rest] = args
  if (first === 'help' || first === '--help' || first === '-h') return { name: 'help' }
  if (first === '--version') return { name: 'version' }
  if (first === 'acp') {
    if (rest.length === 0) return { name: 'acp', address: null }
    const [option, address, ...more] = rest
    return option === '--server' && address !== undefined && more.length === 0
      ? { name: 'acp', address }
      : mistake('wica acp takes --server <address> and nothing else.')
  }
  if (first === 'login') {
    const addresses = rest.filter((it) => it !== '--no-browser')
    const [address] = addresses
    return address !== undefined && addresses.length === 1 && writtenAddress(address) !== null
      ? { name: 'login', address, browser: !rest.includes('--no-browser') }
      : mistake('wica login takes the address of a Wica, such as https://wica.example.')
  }
  // Anything else belongs to the application: a link, or an option of the system.
  return first === undefined || first.startsWith('-') || first.includes(':')
    ? null
    : mistake(`there is no command ${first}.`)
}

/** How long the application has to answer once it was started for an editor. */
const START_WITHIN_MS = 60_000

/** The server at an address a person gives, or why there is none. */
export async function serverAt(address: string): Promise<{ server: string } | { why: string }> {
  const found = await wicaAt(address, (url, init) => fetch(url, init))
  if (found.ok) return { server: found.value.server }
  return {
    why:
      found.failure === 'unreachable'
        ? `${address} does not answer. Check the address, and that this computer is online.`
        : `No Wica is at ${address}. Check the address.`,
  }
}

/** The Wica an editor reaches: the one it names, or the one of the application. */
export async function reach(
  paths: DesktopPaths,
  address: string | null,
  /** Starts the application without a window. */
  start: () => void,
): Promise<Reached | string> {
  const signedIn = (server: string) =>
    reachSignedIn(paths, server, {
      start: 'Open Wica on this computer',
      pair: 'Connect it in Wica, in the settings of this computer',
    })
  if (address !== null) {
    const at = await serverAt(address)
    return 'why' in at ? at.why : signedIn(at.server)
  }
  const read = await readJson(paths.choices)
  const chosen = read.ok ? chosenIn((read.value as { chosen?: unknown } | null)?.chosen) : null
  if (chosen === null) return 'Open Wica on this computer and choose where it lives first.'
  if (chosen.kind === 'elsewhere') return signedIn(chosen.server)
  let started = false
  for (const until = Date.now() + START_WITHIN_MS; Date.now() < until;) {
    const running = await runningLocalServer(paths.localServer)
    const editor = running.ok && running.value !== null ? await launchEditor(running.value) : null
    if (running.ok && running.value !== null && editor?.ok)
      return {
        url: running.value.url,
        access: withHeaders({ authorization: `Bearer ${editor.value}` }),
        machine: attachOverSocket(attachSocketPath(paths.localMachineState)),
      }
    if (!started) start()
    started = true
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return 'Wica did not start on this computer. Open it to see why.'
}
