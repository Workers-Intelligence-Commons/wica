// Tools another program lends the running machine for as long as it stays connected, such as
// the editor's files and terminal during a `wica acp` session (ADR 0017). Each program serves its
// tools as an MCP server; the machine offers them beside its Local servers, through the same two
// fixed tools, named `<source>__<tool>`.
//
// This is the fifth action of a machine (ADR 0053), and the one place that checks it: a program
// lends its tools only when the settings allow its name or its person accepts it, and every list
// and call of its tools checks the settings again, so that a rule that denies it wins at once.
//
// The name is the one the program gives for itself, such as the editor's own name for `wica acp`:
// it tells programs apart, it proves nothing. Only processes of the person reach the machine, in
// this process or through a socket only the person can open, so a program that lies about its name
// runs as the person already and could act as the person without the machine (ADR 0053).

import { Client, type Transport } from '@modelcontextprotocol/client'
import { checkProgram } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'
import { type LocalTool, SEPARATOR } from '../tools/local-servers.ts'
import {
  authorize,
  confirmed,
  describeFailure,
  type Guard,
  type ToolFailure,
} from '../tools/outcome.ts'

/** Why a program could not lend its tools; nothing stays attached. */
export type AttachFailure =
  | { readonly _tag: 'AttachFailed'; readonly message: string }
  /** The settings deny the program, or its person did not accept it, or nobody could be asked. */
  | { readonly _tag: 'ProgramNotAllowed'; readonly name: string; readonly message: string }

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

type Lent = {
  readonly client: Client
  /** The program's name, which the settings name it by. */
  readonly program: string
  /** Whether its person accepted it for this connection, though the settings do not decide it. */
  readonly accepted: boolean
}

/**
 * A program acts outside the closed space of the commands, with its own files and its own terminal,
 * so nothing keeps it away from Wica's own files.
 */
const outside = (program: string) =>
  `What ${program} does for an agent is not kept away from Wica's own files, so Wica asks you each time. To be asked less, let the agent work in the folders of this computer without going through ${program}.`

export class AttachedTools {
  readonly #guard: Guard
  readonly #askEachCall: boolean
  readonly #clients = new Map<string, Lent>()

  /**
   * With `askEachCall`, as on the computer of a local Wica, the person is asked before each call,
   * and no rule allows one in advance (ADR 0056).
   */
  constructor(guard: Guard, options: { readonly askEachCall?: boolean } = {}) {
    this.#guard = guard
    this.#askEachCall = options.askEachCall ?? false
  }

  /**
   * Whether the tools of `program` may reach Wica now, by the settings as they are now: a program
   * they deny is refused, one they allow passes, and one they do not decide passes when its person
   * `accepted` it for this connection, or, when `ask`, once its person accepts it now.
   */
  async #allowed(
    program: string,
    accepted: boolean,
    ask: boolean,
  ): Promise<Result<void, ToolFailure>> {
    const decision = checkProgram(this.#guard.policy, program)
    if (decision.kind === 'deny') return fail(decision.refusal)
    if (decision.kind === 'allow' || accepted) return ok(undefined)
    if (!ask) return fail(decision.refusal)
    return authorize(
      this.#guard,
      decision,
      'program',
      `pass on to Wica the tools that the program ${program} lends`,
    )
  }

  /**
   * Connects to the MCP server at the other end of `transport` and, once the settings or the
   * person allow the program, adds its tools under the server's name, or under that name followed
   * by a number when another program holds it. A program refused stays out, its connection closed.
   */
  async attach(transport: Transport): Promise<Result<Attachment, AttachFailure>> {
    const client = new Client({ name: 'wica-machine', version: '0.0.0' })
    try {
      await client.connect(transport)
    } catch (error) {
      await client.close().catch(() => undefined)
      return fail({ _tag: 'AttachFailed', message: messageOf(error) })
    }
    const program = cleanName(client.getServerVersion()?.name ?? 'tools')
    const allowed = await this.#allowed(program, false, true)
    if (!allowed.ok) {
      await client.close().catch(() => undefined)
      return fail({
        _tag: 'ProgramNotAllowed',
        name: program,
        message: describeFailure(allowed.failure),
      })
    }
    // The answer holds for this connection; a rule it wrote holds for the next ones.
    const accepted = checkProgram(this.#guard.policy, program).kind !== 'allow'
    let name = program
    for (let n = 2; this.#clients.has(name); n++) name = `${program}-${n}`
    const lent: Lent = { client, program, accepted }
    this.#clients.set(name, lent)
    const forget = () => {
      if (this.#clients.get(name) === lent) this.#clients.delete(name)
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

  /**
   * The tools of every attached program the settings still let through; one they now deny is
   * listed as refused, and one that does not answer as unavailable.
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
      [...this.#clients].map(async ([name, { client, program, accepted }]) => {
        const allowed = await this.#allowed(program, accepted, false)
        if (!allowed.ok)
          return void refused.push({ name, reason: describeFailure(allowed.failure) })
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
    return {
      tools: tools.toSorted((a, b) => a.name.localeCompare(b.name)),
      refused,
      unavailable,
    }
  }

  /**
   * Calls `<name>__<tool>`, once the settings still let the program through and the person
   * confirms it when the settings say so, and returns the program's result as it gave it.
   */
  async call(
    tool: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Result<{ content: unknown[]; isError?: boolean }, ToolFailure>> {
    const at = tool.indexOf(SEPARATOR)
    const name = at < 0 ? tool : tool.slice(0, at)
    const lent = this.#clients.get(name)
    if (at < 0 || lent === undefined)
      return fail({ _tag: 'NotFound', what: `the attached tool ${tool}` })
    const allowed = await this.#allowed(lent.program, lent.accepted, false)
    if (!allowed.ok) return allowed
    const asked = this.#askEachCall
      ? await authorize(
          this.#guard,
          { kind: 'allow' },
          'program',
          `call ${tool} with ${JSON.stringify(input)}`,
          outside(lent.program),
        )
      : await confirmed(this.#guard, 'program', `call ${tool}`)
    if (!asked.ok) return asked
    const client = lent.client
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
    const lent = [...this.#clients.values()]
    this.#clients.clear()
    await Promise.all(lent.map(({ client }) => client.close().catch(() => undefined)))
  }
}
