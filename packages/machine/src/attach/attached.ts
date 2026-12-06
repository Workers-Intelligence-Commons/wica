// Tools another program adds to the running machine for as long as it stays connected, such as
// the editor's files and terminal during a `wica acp` session (ADR 0017). Each program serves its
// tools as an MCP server; the machine offers them beside its Local servers, through the same two
// fixed tools, named `<source>__<tool>`.

import { Client, type Transport } from '@modelcontextprotocol/client'
import { fail, ok, type Result } from '../result.ts'
import { type LocalTool, SEPARATOR } from '../tools/local-servers.ts'
import type { ToolFailure } from '../tools/outcome.ts'

/** Why a program could not add its tools; nothing stays attached. */
export type AttachFailure = { readonly _tag: 'AttachFailed'; readonly message: string }

/** Tools a program added, removed when `detach` runs or when its connection closes. */
export type Attachment = {
  /** The name its tools take, `<name>__<tool>`: the server's own name, made unique on the machine. */
  readonly name: string
  readonly detach: () => Promise<void>
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** A name made only of letters, digits and dashes, so that it never holds the separator. */
const cleanName = (name: string) =>
  name.replaceAll(/[^A-Za-z0-9-]+/g, '-').replaceAll(/^-+|-+$/g, '') || 'tools'

export class AttachedTools {
  readonly #clients = new Map<string, Client>()

  /**
   * Connects to the MCP server at the other end of `transport` and adds its tools under the
   * server's name, or under that name followed by a number when another program holds it.
   */
  async attach(transport: Transport): Promise<Result<Attachment, AttachFailure>> {
    const client = new Client({ name: 'wica-machine', version: '0.0.0' })
    try {
      await client.connect(transport)
    } catch (error) {
      await client.close().catch(() => undefined)
      return fail({ _tag: 'AttachFailed', message: messageOf(error) })
    }
    const base = cleanName(client.getServerVersion()?.name ?? 'tools')
    let name = base
    for (let n = 2; this.#clients.has(name); n++) name = `${base}-${n}`
    this.#clients.set(name, client)
    const forget = () => {
      if (this.#clients.get(name) === client) this.#clients.delete(name)
    }
    // The MCP client offers no addEventListener.
    // oxlint-disable-next-line unicorn/prefer-add-event-listener
    client.onclose = forget
    return ok({
      name,
      detach: async () => {
        forget()
        await client.close().catch(() => undefined)
      },
    })
  }

  /** Whether `tool` is named after an attached program. */
  holds(tool: string): boolean {
    const at = tool.indexOf(SEPARATOR)
    return at > 0 && this.#clients.has(tool.slice(0, at))
  }

  /** The tools of every attached program; one that does not answer is listed as unavailable. */
  async listTools(): Promise<{
    tools: LocalTool[]
    unavailable: { name: string; message: string }[]
  }> {
    const tools: LocalTool[] = []
    const unavailable: { name: string; message: string }[] = []
    await Promise.all(
      [...this.#clients].map(async ([name, client]) => {
        try {
          for (const tool of (await client.listTools()).tools) {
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

  /** Calls `<name>__<tool>` and returns the program's result as it gave it. */
  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result<{ content: unknown[]; isError?: boolean }, ToolFailure>> {
    const at = tool.indexOf(SEPARATOR)
    const name = at < 0 ? tool : tool.slice(0, at)
    const client = this.#clients.get(name)
    if (at < 0 || client === undefined)
      return fail({ _tag: 'NotFound', what: `the attached tool ${tool}` })
    try {
      const result = await client.callTool(
        { name: tool.slice(at + SEPARATOR.length), arguments: input },
        signal ? { signal } : {},
      )
      return ok({
        content: (result.content ?? []) as unknown[],
        ...(result.isError ? { isError: true } : {}),
      })
    } catch (error) {
      return fail({ _tag: 'Failed', message: `${name} failed: ${messageOf(error)}` })
    }
  }

  /** Closes the connection to every attached program. */
  async detachAll(): Promise<void> {
    const clients = [...this.#clients.values()]
    this.#clients.clear()
    await Promise.all(clients.map((client) => client.close().catch(() => undefined)))
  }
}
