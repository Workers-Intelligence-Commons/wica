// "Use this computer" (ADR 0095): the program that drives the applications of this computer, and
// the limits its person sets, which it receives when it starts and cannot widen.
//
// This is the one place that starts it, writes its limits and calls its tools, so it is the one
// place that checks them against the machine's settings, at each use (ADR 0052).

import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Client, type Transport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { checkComputer, type ComputerUse } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'
import { type LocalTool, SEPARATOR } from './local-servers.ts'
import { confirmed, type Guard, type ToolFailure } from './outcome.ts'

/** Its tools are `computer__<tool>` among those of the machine. */
export const COMPUTER_SERVER = 'computer'

export type ComputerDriver = {
  /** The program, which the application that runs the machine carries. */
  readonly program: string
  /** Where its limits are written, a folder of Wica's own. */
  readonly folder: string
  /**
   * The processes whose windows no agent sees or touches: those where the person answers Wica, so
   * that no agent answers for them.
   */
  readonly notThese: readonly number[]
  /** The variables of the session of the person, which say where its windows are. */
  readonly session: Readonly<Record<string, string | undefined>>
  readonly os?: NodeJS.Platform
}

/** How to start the program within its limits. */
export type ComputerCommand = {
  readonly command: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
}

/** What a program needs to find the windows of a session, on each system. */
const SESSION = [
  'HOME',
  'PATH',
  'LANG',
  'DISPLAY',
  'XAUTHORITY',
  'WAYLAND_DISPLAY',
  'XDG_RUNTIME_DIR',
  'XDG_SESSION_TYPE',
  'XDG_CURRENT_DESKTOP',
  'XDG_DATA_HOME',
  'XDG_DATA_DIRS',
  'XDG_CONFIG_DIRS',
  'DBUS_SESSION_BUS_ADDRESS',
  'AT_SPI_BUS_ADDRESS',
  'HYPRLAND_INSTANCE_SIGNATURE',
  'SWAYSOCK',
  'NIRI_SOCKET',
]

/** The program measures its use unless told not to, in each of the ways it reads. */
const NO_TELEMETRY = {
  CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false',
  CUA_TELEMETRY_ENABLED: 'false',
  CUA_TELEMETRY: '0',
  DO_NOT_TRACK: '1',
}

/** What an agent may call; the others are the steps of these, which the program checks too. */
const FOR_AGENTS: readonly string[] = ['apps', 'computer', 'browser']

/** What acts on one window, whose process each call names. */
const ON_A_WINDOW = [
  'get_window_state',
  'click',
  'hover',
  'drag',
  'type_text',
  'press_key',
  'scroll',
  'set_value',
  'invoke_menu',
]
const ABOUT_APPLICATIONS = ['apps', 'computer', 'list_apps', 'list_windows', 'launch_app']
const SESSIONS = ['start_session', 'end_session', 'get_session', 'list_sessions', 'run_steps']
const IN_ITS_OWN_BROWSER = ['browser', 'browser_prepare', 'get_browser_state', 'browser_cdp']

/** The longest limits the program accepts. */
const LASTS = '24h'
/** When they are written again, before they end. */
const RENEWED_MS = 23 * 60 * 60 * 1000

/** Rules that hold for every process but `pids`: the program compares numbers, and excludes none. */
const everyOther = (pids: readonly number[]) => {
  const kept = [...new Set(pids)].toSorted((a, b) => a - b)
  return [...kept, Infinity]
    .map((pid, i) => ({
      ...(i === 0 ? {} : { min: (kept[i - 1] as number) + 1 }),
      ...(pid === Infinity ? {} : { max: pid - 1 }),
    }))
    .filter(({ min = 0, max = Infinity }) => min <= max)
}

/** The files that limit the program to `use`, as it reads them. */
export function computerLimits(
  use: ComputerUse,
  { notThese, os = process.platform }: Pick<ComputerDriver, 'notThese' | 'os'>,
): { readonly policy: unknown; readonly applications: unknown } {
  const all = use.use === 'all'
  return {
    // Which tools may be called at all. What is not named here is refused: the whole screen, the
    // clipboard, a recording, another person's process, and the browser where they are signed in.
    policy: {
      allow: {
        tools: [...ABOUT_APPLICATIONS, ...SESSIONS, ...(all ? IN_ITS_OWN_BROWSER : [])],
        rules: ON_A_WINDOW.flatMap((tool) =>
          everyOther(notThese).map((pid) => ({ tool, constraints: { pid } })),
        ),
      },
    },
    applications: all
      ? null
      : {
          version: 3,
          expires_after: LASTS,
          idle_timeout: LASTS,
          allow: { tools: [...ABOUT_APPLICATIONS, ...SESSIONS, ...ON_A_WINDOW] },
          resources: {
            apps: use.apps.map((app) => ({
              [os === 'darwin' ? 'bundle_id' : 'executable']: app,
              launch: true,
              windows: 'all',
              terminate: 'driver_launched',
            })),
            desktop: { display: false },
          },
        },
  }
}

const isKdeOnWayland = ({ session, os = process.platform }: ComputerDriver) =>
  os === 'linux' &&
  Boolean(session['WAYLAND_DISPLAY']) &&
  /\bKDE\b/i.test(session['XDG_CURRENT_DESKTOP'] ?? '')

const environment = (driver: ComputerDriver): Record<string, string> => {
  const kept = SESSION.flatMap((name) => {
    const value = driver.session[name]
    return value === undefined ? [] : [[name, value] as const]
  })
  return {
    ...Object.fromEntries(kept),
    ...NO_TELEMETRY,
    CUA_DRIVER_DISABLE_UNRESTRICTED: '1',
  }
}

/** Writes the limits of `use`, and gives the command that starts the program within them. */
export async function computerCommand(
  driver: ComputerDriver,
  use: ComputerUse,
): Promise<ComputerCommand> {
  const { policy, applications } = computerLimits(use, driver)
  await mkdir(driver.folder, { recursive: true, mode: 0o700 })
  const write = async (name: string, limits: unknown) => {
    const path = join(driver.folder, name)
    await writeFile(path, JSON.stringify(limits, null, 2), { mode: 0o600 })
    return path
  }
  const env: Record<string, string> = {
    ...environment(driver),
    CUA_DRIVER_POLICY_FILE: await write('computer-tools.json', policy),
    CUA_DRIVER_PERMISSION_MODE: applications === null ? 'standard' : 'bounded',
  }
  if (applications !== null) {
    env['CUA_DRIVER_CAPABILITY_MANIFEST_FILE'] = await write(
      'computer-applications.json',
      applications,
    )
    // The person approved them: they are the applications of their own settings.
    env['CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED'] = '1'
  }
  // On macOS alone, the program would otherwise go on in a process this one does not stop.
  const args = driver.os === 'darwin' ? ['mcp', '--direct'] : ['mcp']
  return { command: driver.program, args, env }
}

type Running = { readonly limits: string; readonly since: number; readonly client: Promise<Client> }

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const missing = (message: string) => ({
  tools: [],
  unavailable: [{ name: COMPUTER_SERVER, message }],
})

export class Computer {
  readonly #guard: Guard
  readonly #driver: ComputerDriver
  readonly #open: (command: ComputerCommand) => Transport
  readonly #now: () => number
  #running: Running | null = null
  /** Whether the person let agents use anything, when the settings were last followed. */
  #allowed: boolean
  /** Starts and stops, one at a time. */
  #turn: Promise<unknown> = Promise.resolve()

  constructor(
    guard: Guard,
    driver: ComputerDriver,
    options: {
      readonly open?: (command: ComputerCommand) => Transport
      readonly now?: () => number
    } = {},
  ) {
    this.#guard = guard
    this.#driver = driver
    this.#open =
      options.open ??
      (({ command, args, env }) =>
        new StdioClientTransport({ command, args: [...args], env: { ...env }, stderr: 'ignore' }))
    this.#now = options.now ?? Date.now
    this.#allowed = guard.policy.computer.use !== 'none'
  }

  holds(tool: string): boolean {
    return tool.startsWith(`${COMPUTER_SERVER}${SEPARATOR}`)
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.#turn.then(work)
    this.#turn = done.catch(() => undefined)
    return done
  }

  async #stop(): Promise<void> {
    const running = this.#running
    this.#running = null
    const client = await running?.client.catch(() => null)
    await client?.close().catch(() => undefined)
  }

  /** On KDE, each window is seen only through a setting of the program that the person's choice turns. */
  #seeWindows(on: boolean): Promise<void> {
    if (!isKdeOnWayland(this.#driver)) return Promise.resolve()
    return new Promise((resolve) => {
      execFile(
        this.#driver.program,
        ['kwin-capture', on ? 'on' : 'off'],
        { env: environment(this.#driver), timeout: 10_000 },
        () => resolve(),
      )
    })
  }

  /**
   * Makes the program follow the settings as they are now: one that runs within other limits, or
   * that the person turned off, stops at once.
   */
  settle(): Promise<void> {
    return this.#inTurn(async () => {
      const { computer } = this.#guard.policy
      if (this.#running !== null && this.#running.limits !== JSON.stringify(computer))
        await this.#stop()
      const allowed = computer.use !== 'none'
      if (this.#allowed && !allowed) await this.#seeWindows(false)
      this.#allowed = allowed
    })
  }

  #client(): Promise<Result<Client, ToolFailure>> {
    return this.#inTurn(async () => {
      const { computer } = this.#guard.policy
      const decision = checkComputer(this.#guard.policy)
      if (decision.kind !== 'allow') {
        await this.#stop()
        return fail(decision.refusal)
      }
      const limits = JSON.stringify(computer)
      const old = this.#running !== null && this.#now() - this.#running.since > RENEWED_MS
      if (this.#running !== null && (this.#running.limits !== limits || old)) await this.#stop()
      if (this.#running === null) {
        await this.#seeWindows(true)
        const command = await computerCommand(this.#driver, computer)
        const client = new Client({ name: 'wica-machine', version: '0.0.0' })
        const running: Running = {
          limits,
          since: this.#now(),
          client: client.connect(this.#open(command)).then(() => client),
        }
        // The MCP client offers no addEventListener.
        // oxlint-disable-next-line unicorn/prefer-add-event-listener
        client.onclose = () => {
          if (this.#running === running) this.#running = null
        }
        this.#running = running
      }
      try {
        return ok(await this.#running.client)
      } catch (error) {
        this.#running = null
        return fail({
          _tag: 'Failed' as const,
          message: `what uses this computer did not start: ${messageOf(error)}`,
        })
      }
    })
  }

  /** Its tools, when the settings let agents use this computer; none otherwise. */
  async listTools(): Promise<{
    tools: LocalTool[]
    unavailable: { name: string; message: string }[]
  }> {
    if (checkComputer(this.#guard.policy).kind !== 'allow') return { tools: [], unavailable: [] }
    const client = await this.#client()
    if (!client.ok)
      return missing(client.failure._tag === 'Failed' ? client.failure.message : 'turned off')
    try {
      const { tools } = await client.value.listTools()
      return {
        tools: tools
          .filter(({ name }) => FOR_AGENTS.includes(name))
          .map((tool) => ({
            name: `${COMPUTER_SERVER}${SEPARATOR}${tool.name}`,
            description: `${tool.description ?? ''}${tool.name === 'apps' ? this.#onlyThese() : ''}`,
            inputSchema: tool.inputSchema as Record<string, unknown>,
            ...(tool.annotations
              ? { annotations: tool.annotations as Record<string, unknown> }
              : {}),
          })),
        unavailable: [],
      }
    } catch (error) {
      return missing(messageOf(error))
    }
  }

  /** What an agent needs to know to start an application the person allowed: its exact name. */
  #onlyThese(): string {
    const { use, apps } = this.#guard.policy.computer
    return use === 'apps'
      ? ` The person lets you use only these applications: ${apps.join(', ')}. Launch one by exactly this name. For any other, tell the person that the settings of Wica on this computer add it.`
      : ''
  }

  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result<{ content: unknown[]; isError?: boolean }, ToolFailure>> {
    const decision = checkComputer(this.#guard.policy)
    if (decision.kind !== 'allow') return fail(decision.refusal)
    const name = tool.slice(COMPUTER_SERVER.length + SEPARATOR.length)
    if (!FOR_AGENTS.includes(name)) return fail({ _tag: 'NotFound', what: `the tool ${tool}` })
    const accepted = await confirmed(this.#guard, 'local-server', `call ${tool}`)
    if (!accepted.ok) return accepted
    const client = await this.#client()
    if (!client.ok) return client
    try {
      const result = await client.value.callTool(
        { name, arguments: input },
        signal ? { signal } : {},
      )
      return ok({
        content: (result.content ?? []) as unknown[],
        ...(result.isError ? { isError: true } : {}),
      })
    } catch (error) {
      return fail({ _tag: 'Failed', message: `using this computer failed: ${messageOf(error)}` })
    }
  }

  close(): Promise<void> {
    return this.#inTurn(() => this.#stop())
  }
}
