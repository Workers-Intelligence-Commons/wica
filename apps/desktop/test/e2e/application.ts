// The built application under test: started on a virtual screen, and driven as a person drives it.

import { join } from 'node:path'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { _electron, type ElectronApplication, type Locator, type Page } from 'playwright-core'
import { withHeaders } from '../../../../packages/machine/src/programs/oauth-client/index.ts'
import { launchSession, runningLocalServer } from '../../src/engine/local-record.ts'
import { desktopPaths } from '../../src/paths.ts'
import type { Screen } from './screen.ts'

const root = join(import.meta.dir, '../..')
/** The application made by the packager, or the one built in `dist`. */
const packaged = process.env['WICA_E2E_APPLICATION']

export async function eventually<A>(
  what: string,
  attempt: () => A | null | undefined | false | Promise<A | null | undefined | false>,
  timeoutMs = 20_000,
): Promise<A> {
  const until = Date.now() + timeoutMs
  let last: unknown
  while (Date.now() < until) {
    try {
      const value = await attempt()
      if (value !== null && value !== undefined && value !== false) return value
    } catch (error) {
      last = error
    }
    await Bun.sleep(50)
  }
  throw new Error(`gave up waiting for ${what}${last === undefined ? '' : `: ${String(last)}`}`)
}

export type Running = {
  readonly electron: ElectronApplication
  /** The window that shows the page `name` of the application. */
  readonly page: (name: 'choose' | 'settings' | 'question' | 'microphone' | 'quit') => Promise<Page>
  /** The window of the chosen Wica. */
  readonly wica: () => Promise<Page>
  readonly open: () => readonly string[]
  readonly pid: number
  /** Waits for the application to end by itself. */
  readonly ended: () => Promise<void>
}

/** The command that starts the application under test. */
export const programOf = (): readonly string[] =>
  packaged === undefined ? [join(root, 'node_modules/electron/dist/electron'), root] : [packaged]

export async function startApplication(
  screen: Screen,
  args: readonly string[] = [],
  env: Readonly<Record<string, string>> = {},
): Promise<Running> {
  const [program = '', ...folder] = programOf()
  const electron = await _electron.launch({
    executablePath: program,
    args: [...folder, ...args],
    env: { ...screen.env, WICA_KEYCHAIN: 'file', ...env },
    timeout: 30_000,
  })
  let gone = false
  const ended = new Promise<void>((resolve) =>
    electron.once('close', () => {
      gone = true
      resolve()
    }),
  )
  const windows = () => (gone ? [] : electron.windows().filter((it) => !it.isClosed()))
  return {
    electron,
    pid: electron.process().pid ?? 0,
    async page(name) {
      const page = await eventually(`the page ${name}`, () =>
        windows().find((it) => it.url() === `wica-application://pages/${name}`),
      )
      // It takes no press at first.
      await page.waitForFunction(() => !document.documentElement.matches('.fresh'))
      return page
    },
    wica: () =>
      eventually('the window of Wica', () =>
        windows().find((it) => /^https?:/.test(it.url()) && !it.url().includes('launch')),
      ),
    open: () => windows().map((it) => it.url()),
    ended: () => ended,
  }
}

/** The person of the Wica on this computer, through its own address. */
export async function localClient(screen: Screen) {
  const paths = desktopPaths({}, screen.home)
  return eventually('the Wica on this computer', async () => {
    const record = await runningLocalServer(paths.localServer)
    if (!record.ok || record.value === null) return null
    const session = await launchSession(record.value)
    if (!session.ok) return null
    const { url, pid } = record.value
    return {
      pid,
      url,
      client: createWicaClient({ url, ...withHeaders({ cookie: session.value }) }),
    }
  })
}

export const runs = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Presses a button that closes its own window, which may go before the press is reported. */
export const pressLast = (button: Locator): Promise<void> =>
  button.click().catch((error: unknown) => {
    if (!String(error).includes('has been closed')) throw error
  })
