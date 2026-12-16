// The Local servers of the machine: MCP servers whose configuration Wica holds and which run on
// this machine only, when its policy accepts them. A server starts at its first use; one the
// policy neither accepts nor refuses starts once its person accepts it then (ADR 0048).

import { Client, type Transport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { checkLocalServer, commandLine } from '../policy/policy.ts'
import type { LocalServerConfig } from '../protocol/frames.ts'
import { fail, ok, type Result } from '../result.ts'
import { authorize, describeFailure, type Guard, type ToolFailure } from './outcome.ts'

/** Starts a Local server and returns the transport to it. */
export type OpenLocalServer = (config: LocalServerConfig) => Transport

export const stdioLocalServer =
  (cwd: string | undefined): OpenLocalServer =>
  (config) =>
    new StdioClientTransport({
      command: config.command,
      args: [...config.args],
      ...(cwd ? { cwd } : {}),
      stderr: 'ignore',
    })

export type LocalTool = {
  readonly name: string
  readonly description?: string
  readonly inputSchema: Record<string, unknown>
  readonly annotations?: Record<string, unknown>
}

export type LocalServersStatus = {
  readonly accepted: readonly string[]
  /** The servers the settings do not decide: the machine asks its person at their first use. */
  readonly undecided: readonly string[]
  readonly refused: readonly { readonly name: string; readonly reason: string }[]
}

/** A Local server's tool is named `<server>__<tool>` among the machine's tools. */
export const SEPARATOR = '__'

type Entry = {
  config: LocalServerConfig
  client: Promise<Client> | null
  /** Whether the settings or the person's answer let it start in this run. */
  accepted: boolean
  /** The question to the person while it is asked. */
  asking: Promise<Result<void, ToolFailure>> | null
}

const sameConfig = (a: LocalServerConfig, b: LocalServerConfig) =>
  a.command === b.command &&
  a.args.length === b.args.length &&
  a.args.every((x, i) => x === b.args[i])

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export class LocalServers {
  readonly #guard: Guard
  readonly #open: OpenLocalServer
  readonly #servers = new Map<string, Entry>()
  #refused: { name: string; reason: string }[] = []

  constructor(guard: Guard, open: OpenLocalServer) {
    this.#guard = guard
    this.#open = open
  }

  /**
   * Takes the configurations Wica holds. The policy decides which ones run, and which wait for
   * their person's answer; a server whose configuration changed or went away is stopped.
   */
  async update(configs: readonly LocalServerConfig[]): Promise<LocalServersStatus> {
    const kept = new Map<string, { config: LocalServerConfig; accepted: boolean }>()
    const refused: { name: string; reason: string }[] = []
    for (const config of configs) {
      const decision = checkLocalServer(this.#guard.policy, config)
      if (decision.kind !== 'deny')
        kept.set(config.name, { config, accepted: decision.kind === 'allow' })
      else {
        refused.push({
          name: config.name,
          reason:
            decision.refusal._tag === 'LocalServerNotAllowed' ? decision.refusal.reason : 'refused',
        })
      }
    }
    for (const [name, entry] of this.#servers) {
      const next = kept.get(name)
      if (next === undefined || !sameConfig(next.config, entry.config)) {
        this.#servers.delete(name)
        await this.#closeEntry(entry)
      }
    }
    for (const [name, { config, accepted }] of kept) {
      const entry = this.#servers.get(name)
      if (entry === undefined)
        this.#servers.set(name, { config, client: null, accepted, asking: null })
      else entry.accepted ||= accepted
    }
    this.#refused = refused
    return this.status()
  }

  status(): LocalServersStatus {
    const entries = [...this.#servers]
    return {
      accepted: entries.filter(([, e]) => e.accepted).map(([name]) => name),
      undecided: entries.filter(([, e]) => !e.accepted).map(([name]) => name),
      refused: this.#refused,
    }
  }

  /** Lets the server start: at once when accepted, otherwise once its person accepts it. */
  async #accept(entry: Entry): Promise<Result<void, ToolFailure>> {
    if (entry.accepted) return ok(undefined)
    if (entry.asking === null) {
      const asking = (async () => {
        // The settings may have changed since, by another answer.
        const decision = checkLocalServer(this.#guard.policy, entry.config)
        const summary = `start the Local server ${entry.config.name}: ${commandLine(entry.config)}`
        const answered = await authorize(this.#guard, decision, 'local-server', summary)
        if (answered.ok) entry.accepted = true
        return answered
      })()
      entry.asking = asking
      void asking.finally(() => {
        if (entry.asking === asking) entry.asking = null
      })
    }
    return entry.asking
  }

  #client(entry: Entry): Promise<Client> {
    if (entry.client) return entry.client
    const connecting = (async () => {
      const client = new Client({ name: 'wica-machine', version: '0.0.0' })
      // The MCP client offers no addEventListener.
      // oxlint-disable-next-line unicorn/prefer-add-event-listener
      client.onclose = () => {
        if (entry.client === connecting) entry.client = null
      }
      await client.connect(this.#open(entry.config))
      return client
    })()
    entry.client = connecting
    connecting.catch(() => {
      if (entry.client === connecting) entry.client = null
    })
    return connecting
  }

  async #closeEntry(entry: Entry) {
    const client = await entry.client?.catch(() => null)
    await client?.close().catch(() => undefined)
  }

  /**
   * The tools of every accepted server. A server whose person refused it, or that nobody could
   * ask about, is listed as refused, like one the settings refuse (ADR 0048); a server that
   * cannot start is listed as unavailable.
   */
  async listTools(): Promise<{
    tools: LocalTool[]
    refused: { name: string; reason: string }[]
    unavailable: { name: string; message: string }[]
  }> {
    const tools: LocalTool[] = []
    const refused: { name: string; reason: string }[] = []
    const unavailable: { name: string; message: string }[] = []
    await Promise.all(
      [...this.#servers].map(async ([name, entry]) => {
        const accepted = await this.#accept(entry)
        if (!accepted.ok)
          return void refused.push({ name, reason: describeFailure(accepted.failure) })
        try {
          const listed = await (await this.#client(entry)).listTools()
          for (const tool of listed.tools) {
            tools.push({
              name: `${name}${SEPARATOR}${tool.name}`,
              ...(tool.description === undefined ? {} : { description: tool.description }),
              inputSchema: tool.inputSchema as Record<string, unknown>,
              ...(tool.annotations
                ? { annotations: tool.annotations as Record<string, unknown> }
                : {}),
            })
          }
        } catch (error) {
          unavailable.push({ name, message: messageOf(error) })
        }
      }),
    )
    return {
      tools: tools.toSorted((a, b) => a.name.localeCompare(b.name)),
      refused,
      unavailable,
    }
  }

  /** Calls `<server>__<tool>` and returns the server's result as it gave it. */
  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result<{ content: unknown[]; isError?: boolean }, ToolFailure>> {
    const at = tool.indexOf(SEPARATOR)
    const name = at < 0 ? tool : tool.slice(0, at)
    const entry = this.#servers.get(name)
    if (at < 0 || entry === undefined) {
      const refused = this.#refused.find((r) => r.name === name)
      if (refused) return fail({ _tag: 'LocalServerNotAllowed', name, reason: refused.reason })
      return fail({ _tag: 'NotFound', what: `the Local server tool ${tool}` })
    }
    const accepted = await this.#accept(entry)
    if (!accepted.ok) return accepted
    try {
      const client = await this.#client(entry)
      const result = await client.callTool(
        { name: tool.slice(at + SEPARATOR.length), arguments: input },
        signal ? { signal } : {},
      )
      return ok({
        content: (result.content ?? []) as unknown[],
        ...(result.isError ? { isError: true } : {}),
      })
    } catch (error) {
      return fail({
        _tag: 'Failed',
        message: `the Local server ${name} failed: ${messageOf(error)}`,
      })
    }
  }

  async closeAll(): Promise<void> {
    const entries = [...this.#servers.values()]
    this.#servers.clear()
    await Promise.all(entries.map((e) => this.#closeEntry(e)))
  }
}
