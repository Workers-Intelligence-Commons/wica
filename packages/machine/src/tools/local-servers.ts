// The Local servers of the machine: MCP servers whose configuration the hub holds and which run on
// this machine only, when its policy accepts them. A server starts at its first use.

import { Client, type Transport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { checkLocalServer, type Policy } from '../policy/policy.ts'
import type { LocalServerConfig } from '../protocol/frames.ts'
import { fail, ok, type Result } from '../result.ts'
import type { ToolFailure } from './outcome.ts'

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
  readonly refused: readonly { readonly name: string; readonly reason: string }[]
}

/** A Local server's tool is named `<server>__<tool>` among the machine's tools. */
export const SEPARATOR = '__'

type Entry = { config: LocalServerConfig; client: Promise<Client> | null }

const sameConfig = (a: LocalServerConfig, b: LocalServerConfig) =>
  a.command === b.command &&
  a.args.length === b.args.length &&
  a.args.every((x, i) => x === b.args[i])

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export class LocalServers {
  readonly #policy: Policy
  readonly #open: OpenLocalServer
  readonly #servers = new Map<string, Entry>()
  #refused: { name: string; reason: string }[] = []

  constructor(policy: Policy, open: OpenLocalServer) {
    this.#policy = policy
    this.#open = open
  }

  /**
   * Takes the configurations the hub holds. The policy decides which ones run; a server whose
   * configuration changed or went away is stopped.
   */
  async update(configs: readonly LocalServerConfig[]): Promise<LocalServersStatus> {
    const accepted = new Map<string, LocalServerConfig>()
    const refused: { name: string; reason: string }[] = []
    for (const config of configs) {
      const decision = checkLocalServer(this.#policy, config)
      if (decision.ok) accepted.set(config.name, config)
      else {
        refused.push({
          name: config.name,
          reason:
            decision.failure._tag === 'LocalServerNotAllowed' ? decision.failure.reason : 'refused',
        })
      }
    }
    for (const [name, entry] of this.#servers) {
      const next = accepted.get(name)
      if (next === undefined || !sameConfig(next, entry.config)) {
        this.#servers.delete(name)
        await this.#closeEntry(entry)
      }
    }
    for (const [name, config] of accepted) {
      if (!this.#servers.has(name)) this.#servers.set(name, { config, client: null })
    }
    this.#refused = refused
    return this.status()
  }

  status(): LocalServersStatus {
    return { accepted: [...this.#servers.keys()], refused: this.#refused }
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

  /** The tools of every accepted server; a server that cannot start is listed as unavailable. */
  async listTools(): Promise<{
    tools: LocalTool[]
    unavailable: { name: string; message: string }[]
  }> {
    const tools: LocalTool[] = []
    const unavailable: { name: string; message: string }[] = []
    await Promise.all(
      [...this.#servers].map(async ([name, entry]) => {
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
    return { tools: tools.toSorted((a, b) => a.name.localeCompare(b.name)), unavailable }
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
