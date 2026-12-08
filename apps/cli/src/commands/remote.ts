// The commands that join this machine and the command line to a remote server: `wica login` signs
// the command line in, `wica pair` pairs the machine (ADR 0012), and `wica machine` connects it.

import { hostname } from 'node:os'
import {
  attachSocketPath,
  describeMachine,
  keyStores,
  pair as pairMachine,
  startMachine,
  systemKeychain,
} from '@workers-intelligence-commons/wica-machine'
import { openBrowser } from '../browser.ts'
import { saveTokens, signIn } from '@workers-intelligence-commons/wica-oauth-client'
import { CLIENT_NAME, SUITES } from '../config.ts'
import { terminalConfirm } from '../confirm.ts'
import type { CliPaths } from '../paths.ts'

type Common = {
  readonly paths: CliPaths
  readonly log: (line: string) => void
  /** Resolves when the person asks the command to stop. */
  readonly stopped: Promise<void>
}

const signalOf = (stopped: Promise<void>) => {
  const controller = new AbortController()
  void stopped.then(() => controller.abort())
  return controller.signal
}

export async function login(options: Common & { readonly wica: string }): Promise<number> {
  const signedIn = await signIn({
    wica: options.wica,
    clientName: CLIENT_NAME,
    show: (url) => options.log(`Approve the command line at: ${url}`),
    openBrowser,
    signal: signalOf(options.stopped),
  })
  if (!signedIn.ok) {
    options.log(`The sign-in failed: ${signedIn.failure._tag}.`)
    return 1
  }
  const saved = await saveTokens(options.paths.credentials, options.wica, signedIn.value)
  if (!saved.ok) {
    options.log(`Could not save the credentials in ${options.paths.credentials}.`)
    return 1
  }
  options.log(`The command line is signed in to ${options.wica}.`)
  return 0
}

export async function pair(
  options: Common & {
    readonly wica: string
    readonly machineName: string | null
    readonly browser: boolean
  },
): Promise<number> {
  const paired = await pairMachine({
    wica: options.wica,
    name: options.machineName ?? hostname(),
    description: await describeMachine(),
    suites: SUITES,
    keyStores: keyStores(options.paths.machine.keys).preferred,
    statePath: options.paths.machine.state,
    show: ({ code, url }) => options.log(`Approve the code ${code} at: ${url}`),
    ...(options.browser ? { openBrowser } : {}),
    signal: signalOf(options.stopped),
  })
  if (!paired.ok) {
    options.log(`The pairing failed: ${paired.failure._tag}.`)
    return 1
  }
  options.log(`This machine is paired with ${options.wica}. Connect it with: wica machine`)
  return 0
}

export async function machine(
  options: Common & {
    readonly env: Readonly<Record<string, string | undefined>>
    readonly home: string
  },
): Promise<number> {
  const started = await startMachine({
    env: options.env,
    home: options.home,
    suites: SUITES,
    keychain: systemKeychain(),
    confirm: terminalConfirm(),
    // `wica acp` adds the editor's tools here while a session lasts (ADR 0017).
    attachPath: attachSocketPath(options.paths.machine.state),
    onListenFailure: (failure) =>
      options.log(`Editors cannot add their tools to this machine: ${failure._tag}.`),
    onEvent: (event) => {
      if (event.type === 'connected') options.log('Connected to Wica.')
      if (event.type === 'disconnected')
        options.log(`Disconnected (${event.reason}); trying again in ${event.retryInMs} ms.`)
      if (event.type === 'refused') options.log(`Wica refused this machine: ${event.reason}`)
    },
  })
  if (!started.ok) {
    options.log(
      started.failure._tag === 'NotPaired'
        ? 'This machine is paired with no server: run wica pair <address>.'
        : `The machine could not start: ${started.failure._tag}.`,
    )
    return 1
  }
  await options.stopped
  await started.value.stop()
  return 0
}
