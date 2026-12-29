// `wica login`: signs the command line in to a Wica, through the browser or with a code the person
// pastes, so that `wica acp` reaches it (ADR 0016).

import { createInterface } from 'node:readline'
import { COMMAND_LINE_CLIENT, interfacePages } from '@workers-intelligence-commons/wica-client/api'
import { openBrowser } from './browser.ts'
import { signInFailure } from './messages.ts'
import { saveTokens, SIGN_IN_TIMEOUT_MS, signIn } from './oauth-client/index.ts'

type Env = Readonly<Record<string, string | undefined>>

const signalOf = (stopped: Promise<void>) => {
  const controller = new AbortController()
  void stopped.then(() => controller.abort())
  return controller.signal
}

/** Why no browser of this computer can open, or `null` when one may. */
export function noBrowserHere(env: Env, os: NodeJS.Platform = process.platform): string | null {
  if (env.SSH_CONNECTION || env.SSH_TTY) return 'this is an SSH session'
  if (os === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) return 'this computer has no display'
  return null
}

/** A line the person types on standard input, or `null` when it closes or the wait ends. */
export function readLine(prompt: string, log: (line: string) => void) {
  return (signal: AbortSignal) =>
    new Promise<string | null>((resolve) => {
      log(prompt)
      const lines = createInterface({ input: process.stdin })
      let done = false
      const finish = (line: string | null) => {
        if (done) return
        done = true
        signal.removeEventListener('abort', closed)
        lines.close()
        resolve(line)
      }
      const closed = () => finish(null)
      signal.addEventListener('abort', closed, { once: true })
      lines.once('line', (line) => finish(line))
      lines.once('close', closed)
    })
}

/** A wait as the person reads it: `10 minutes`, or `5 seconds` below a minute. */
export const duration = (ms: number) =>
  ms >= 60_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} seconds`

export type LoginOptions = {
  readonly wica: string
  /** The file that keeps the sign-ins. */
  readonly credentials: string
  readonly log: (line: string) => void
  /** Resolves when the person asks the command to stop. */
  readonly stopped: Promise<void>
  /** `false` for --no-browser. */
  readonly browser: boolean
  readonly env: Env
  /** Reads the code the person pastes; standard input by default. */
  readonly read?: (signal: AbortSignal) => Promise<string | null>
  readonly timeoutMs?: number
  readonly openBrowser?: (url: string) => Promise<boolean>
}

/** `wica login`: signs this computer's `wica` in to a Wica, and returns the exit code. */
export async function login(options: LoginOptions): Promise<number> {
  const { log, wica } = options
  const timeoutMs = options.timeoutMs ?? SIGN_IN_TIMEOUT_MS
  const elsewhere = options.browser ? noBrowserHere(options.env) : 'you asked for --no-browser'
  if (options.browser && elsewhere !== null)
    log(`No browser opens here (${elsewhere}): you will paste a code instead.`)
  const signedIn = await signIn({
    wica,
    client: { id: COMMAND_LINE_CLIENT },
    show: (url) =>
      elsewhere === null
        ? log(
            `Allow the command line in the browser that opens. If none does, open: ${url}\n` +
              `Waiting up to ${duration(timeoutMs)}. Without a browser here, run: wica login ${wica} --no-browser`,
          )
        : log(
            `Open this address in a browser, sign in to ${wica} there, and allow the command line:\n  ${url}`,
          ),
    answer:
      elsewhere === null
        ? { kind: 'browser', openBrowser: options.openBrowser ?? openBrowser }
        : {
            kind: 'paste',
            page: interfacePages.signInCode,
            read:
              options.read ??
              readLine(
                `Then paste here the code the page shows (within ${duration(timeoutMs)}):`,
                log,
              ),
          },
    timeoutMs,
    signal: signalOf(options.stopped),
  })
  if (!signedIn.ok) {
    log(signInFailure(signedIn.failure, wica))
    return 1
  }
  const saved = await saveTokens(options.credentials, wica, signedIn.value)
  if (!saved.ok) {
    log(`Could not save the credentials in ${options.credentials}.`)
    return 1
  }
  log(`The command line is signed in to ${wica}. Editors reach it with: wica acp --server ${wica}`)
  return 0
}
