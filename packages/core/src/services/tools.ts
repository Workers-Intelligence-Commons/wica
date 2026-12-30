// The services as the tools of one agent (ADR 0056): the agent finds them by searching, then uses
// the one it found, so a conversation starts with two tools rather than with every one. In the open
// mode, whose own search finds tools, each service is a tool of its own. The rules on tool calls
// and the permission cards see the service a call reaches, whichever way it came.

import {
  type Item,
  listedTools,
  type PermissionAnswer,
  type PermissionRequest,
  type PromiseTools,
  replay,
  type ToolRequest,
  type ToolRun,
  type ToolSpec,
  type ToolsPort,
  type ToolMode,
} from '@workers-intelligence-commons/harness'
import {
  calledTool,
  FIND_TOOLS,
  USE_TOOL,
  WAIT_QUESTION,
  type WaitQuestion,
} from '@workers-intelligence-commons/wica-client/api'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import { LOAD_SKILL_TOOL } from '@workers-intelligence-commons/harness/skills'
import { Effect, Result } from 'effect'
import { nameOnly } from './words.ts'
import { MACHINE_TOOL_META } from '../permissions/port.ts'
import {
  type Agreement,
  type Lasting,
  type Caller,
  type CallWay,
  Ran,
  type ServiceKind,
  type CallOutcome,
  type Service,
  type Services,
} from './contract.ts'

/** Set on the tool of every service, so the rules on tool calls can tell them apart. */
export const SERVICE_META = { source: 'wica-service' } as const

const annotations = (readOnlyHint: boolean) => ({ readOnlyHint, openWorldHint: false })

const FIND: ToolSpec = {
  name: FIND_TOOLS,
  description:
    'Find what you can do in Wica for the person: everything they can do in its pages, such as connecting a service like Notion, sharing a machine, setting a limit, writing a skill or changing the theme. Returns the tools that match, with what each takes. Call one with use_wica_tool; one marked `propose` changes a permission, so send it to propose_change instead.',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'What you want to do, in a few words. Leave out to list every tool by name.',
      },
    },
    additionalProperties: false,
  },
  modes: ['awaited'],
  annotations: annotations(true),
  meta: SERVICE_META,
}

const USE: ToolSpec = {
  name: USE_TOOL,
  description:
    'Use a tool that find_wica_tools returned. Wica asks the person itself when they must agree, sign in or give a key, and gives you the result once they have.',
  inputSchema: {
    type: 'object',
    properties: {
      tool: { type: 'string', description: 'The name of the tool.' },
      input: { type: 'object', description: 'What it takes, as find_wica_tools described it.' },
    },
    required: ['tool'],
    additionalProperties: false,
  },
  modes: ['awaited'],
  annotations: annotations(false),
  meta: SERVICE_META,
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The tool of the skills that conversations opened before ADR 0056 still hold, whose model goes on
 * calling it. No other conversation lists it.
 */
const EARLIER: ToolSpec = {
  name: 'create_skill',
  description: "Saves a new skill in the person's private skills, once they approve it.",
  inputSchema: { type: 'object' },
  modes: ['awaited'],
  annotations: annotations(false),
  meta: { source: 'wica-skills' },
}

/** A call of that tool as the service that does it now; `null` for every other call. */
function earlierCall(tool: string, input: unknown): { tool: string; input: unknown } | null {
  if (tool !== EARLIER.name || !isRecord(input) || !('instructions' in input)) return null
  const { instructions: body, ...rest } = input
  return { tool, input: { ...rest, body } }
}

/** Whether the services decide on a call of this tool, rather than the rules alone. */
export const isOwnTool = (request: RuledTool): boolean =>
  request.meta.source === SERVICE_META.source ||
  request.meta.source === EARLIER.meta?.source ||
  kindOfTool(request) !== null

/** Whether an agent may call the service, or propose it, so it is worth finding. */
const offered = ({ kind }: Service) => kind !== 'answer'
/** A change of permission, which an agent finds only to propose it. */
const proposed = ({ kind }: Service) => kind === 'permission'

const specOf = (service: Service): ToolSpec => ({
  name: service.name,
  description: service.description,
  inputSchema: service.input as Record<string, unknown>,
  modes: ['awaited'],
  annotations: {
    readOnlyHint: service.kind === 'read',
    destructiveHint: service.kind === 'erases',
    openWorldHint: false,
  },
  meta: SERVICE_META,
})

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** The start two words share when they are forms of one, such as `connect` and `connecting`. */
const alike = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)))

const MOST = 8

/** The services that match `query` best, those whose name matches before the others. */
export function findServices(services: readonly Service[], query: string): readonly Service[] {
  const asked = wordsOf(query)
  return services
    .map((service) => {
      const name = wordsOf(service.name.replaceAll('_', ' '))
      const said = wordsOf(service.description)
      const score = asked.reduce(
        (sum, word) =>
          sum +
          (name.some((it) => alike(it, word)) ? 3 : 0) +
          (said.some((it) => alike(it, word)) ? 1 : 0),
        0,
      )
      return { service, score }
    })
    .filter(({ score }) => score > 0)
    .toSorted((a, b) => b.score - a.score || a.service.name.localeCompare(b.service.name))
    .slice(0, MOST)
    .map(({ service }) => service)
}

const wayOf = ({ mode, at, answered }: ToolRequest, signal?: AbortSignal): CallWay => ({
  mode,
  at,
  ...(answered === undefined ? {} : { answered }),
  ...(signal ? { signal } : {}),
})

const said = (value: unknown, isError = false): ToolRun => ({
  type: 'done',
  output: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
})

/** Whose the thing or the person that `value` shows is, when it says so. */
function ownerIn(value: Record<string, unknown>): string | null {
  const { owner, id, username } = value
  if (typeof owner === 'string') return owner
  // What an organization has was named by any of its members.
  if (isRecord(owner)) return typeof owner.id === 'string' ? owner.id : null
  return username !== undefined && typeof id === 'string' ? id : null
}

/**
 * What a service gives an agent of `person`, where the names others chose are only names (ADR 0082):
 * those of other people and of what is theirs. The agent names each thing by its identifier.
 */
export function namesOfOthers(value: unknown, person: string, theirs = false): unknown {
  if (Array.isArray(value)) return value.map((it) => namesOfOthers(it, person, theirs))
  if (!isRecord(value)) return value
  const owner = ownerIn(value)
  const others = owner === null ? theirs : owner !== person
  return Object.fromEntries(
    Object.entries(value).map(([key, held]) => [
      key,
      others && (key === 'name' || key === 'title') && typeof held === 'string'
        ? nameOnly(held)
        : namesOfOthers(held, person, others),
    ]),
  )
}

function runOf(name: string, outcome: CallOutcome): ToolRun {
  switch (outcome.type) {
    case 'done':
      return said(outcome.value ?? 'Done.')
    case 'refused': {
      const { error, reason } = outcome.refusal
      return said(reason === undefined ? error : `${error}: ${reason}`, true)
    }
    case 'ran':
      return outcome.tool
    case 'waiting':
      return {
        type: 'question',
        question: {
          type: WAIT_QUESTION,
          service: name,
          wait: outcome.wait,
        } satisfies WaitQuestion,
      }
  }
}

/** The services as the tools of the agent `callerOf` names for each call. */
export function serviceTools(options: {
  readonly services: () => Services
  readonly mode: ToolMode
  /** Whether the conversation has an agent, which has the services marked `direct` from the start. */
  readonly withAgent?: boolean
  /** The only services the conversation has, each a tool of its own; absent, it finds every one. */
  readonly only?: readonly string[]
  readonly callerOf: (callId: string) => Promise<Caller>
  /** The names of the tools the conversation was opened with; none before it is open. */
  readonly openedWith: (conversationId: string) => Promise<readonly string[]>
}): PromiseTools {
  const all = () => [...options.services().all.values()].filter(offered)
  return {
    async list(conversationId) {
      const { only } = options
      if (only !== undefined)
        return all()
          .filter(({ name }) => only.includes(name))
          .map(specOf)
      if (options.mode !== 'fixed')
        return [
          FIND,
          // The texts Wica gives its agents name both, and a script may call either (ADR 0104).
          ...(options.mode === 'script' ? [USE] : []),
          ...all()
            .filter((service) => !proposed(service))
            .map(specOf),
        ]
      const opened = await options.openedWith(conversationId)
      const holds = opened.includes(EARLIER.name)
      // A conversation opened before keeps the tools it was opened with (ADR 0033).
      const direct =
        options.withAgent === true
          ? all()
              .filter((service) => service.direct === true)
              .filter((service) => opened.length === 0 || opened.includes(service.name))
              .map(specOf)
          : []
      return holds ? [FIND, USE, EARLIER, ...direct] : [FIND, USE, ...direct]
    },
    async run(request: ToolRequest) {
      if (options.only !== undefined && !options.only.includes(request.tool))
        return said(`This conversation has no tool ${request.tool}.`, true)
      if (request.tool === FIND_TOOLS) {
        const query = isRecord(request.input) ? request.input.query : undefined
        if (typeof query !== 'string' || query.trim() === '')
          return said({ tools: all().map((service) => service.name) })
        return said({
          tools: findServices(all(), query).map((service) => ({
            name: service.name,
            description: service.description,
            input: service.input,
            ...(proposed(service) ? { propose: true } : {}),
          })),
        })
      }
      const { tool: name, input } =
        earlierCall(request.tool, request.input) ?? calledTool(request.tool, request.input)
      const caller = await options.callerOf(request.callId)
      const outcome = await options.services().call(caller, name, input, wayOf(request))
      return runOf(
        name,
        outcome.type === 'done'
          ? { ...outcome, value: namesOfOthers(outcome.value, caller.principal.personId) }
          : outcome,
      )
    },
  }
}

/** Set on the tools a conversation has over itself, such as its history and its timers. */
export const AGENT_TOOL_META = { source: 'wica-agent' } as const

export { MACHINE_TOOL_META }

type RuledTool = Pick<PermissionRequest, 'tool' | 'annotations' | 'meta'>

/**
 * The tools of a machine in a conversation opened before they said whose they are: their name
 * alone tells, since no Connector may take it.
 */
const EARLIER_MACHINE_TOOL = /^machines__/u
const sourceOf = ({ tool, meta }: RuledTool): unknown =>
  meta.source ?? (EARLIER_MACHINE_TOOL.test(tool) ? MACHINE_TOOL_META.source : undefined)

/**
 * Who decides on a call of a tool Wica gives a conversation besides its services; `null` for the
 * tools of a Connector, whose calls the rules decide where the agent runs.
 */
export function kindOfTool(ruled: RuledTool): ServiceKind | null {
  const { tool, annotations: hints } = ruled
  if (tool === ASK_USER_TOOL) return 'own'
  if (tool === LOAD_SKILL_TOOL) return 'read'
  const reads = hints.readOnlyHint === true
  switch (sourceOf(ruled)) {
    case AGENT_TOOL_META.source:
      return reads ? 'read' : 'own'
    case MACHINE_TOOL_META.source:
      return reads ? 'read' : 'change'
    default:
      return null
  }
}

/** A tool of `port` as a service of one conversation. */
export const serviceOf = (
  port: ToolsPort | null,
  kind: ServiceKind,
  ruled: RuledTool,
): Service => ({
  name: ruled.tool,
  description: '',
  kind,
  // The conversation lists only the tools it has the right to.
  right: async () => null,
  input: {},
  ruled: { annotations: ruled.annotations, meta: ruled.meta },
  async run({ from }, input) {
    if (port === null || !from) throw new Error(`${ruled.tool} runs for a conversation only`)
    const { signal, ...way } = from.way
    const { conversationId, callId } = from
    const request = { conversationId, callId, tool: ruled.tool, input, ...way }
    const ended = await Effect.runPromise(
      Effect.result(port.run(request)),
      signal ? { signal } : {},
    )
    return new Ran(Result.isSuccess(ended) ? ended.success : said(ended.failure.message, true))
  },
})

/**
 * `port` with every call of a tool of Wica's own checked and kept as a call of a service is
 * (ADR 0056): the rules on tool calls answer before the tool runs, such as before a command leaves
 * for a machine, and a call that arrives twice acts once. The tools of a Connector pass as they
 * are.
 */
export function checkedTools(
  port: ToolsPort,
  options: {
    readonly services: () => Services
    readonly callerOf: (callId: string) => Promise<Caller>
  },
): ToolsPort {
  let known: ReadonlyMap<string, ToolSpec> = new Map()
  const list: ToolsPort['list'] = (conversationId) =>
    Effect.tap(port.list(conversationId), (listing) =>
      Effect.sync(() => {
        known = new Map(listedTools(listing).map((spec) => [spec.name, spec]))
      }),
    )
  return {
    ...port,
    list,
    run: (request) =>
      Effect.gen(function* () {
        if (!known.has(request.tool)) yield* list(request.conversationId)
        const spec = known.get(request.tool)
        const ruled = {
          tool: request.tool,
          annotations: spec?.annotations ?? {},
          meta: spec?.meta ?? {},
        }
        const kind = kindOfTool(ruled)
        if (kind === null) return yield* port.run(request)
        return yield* Effect.promise(async (signal) => {
          const caller = await options.callerOf(request.callId)
          const called = await options
            .services()
            .call(caller, serviceOf(port, kind, ruled), request.input, wayOf(request, signal))
          return runOf(request.tool, called)
        })
      }),
  }
}

/**
 * The call of one of Wica's own tools that waits for the person in the conversation, as its check
 * reads it; `null` when none of this identifier waits, or when the rules alone decide on it.
 */
export function waitingCall(
  items: readonly Item[],
  conversationId: string,
  callId: string,
): PermissionRequest | null {
  const request = pendingCall(items, conversationId, callId)
  return request !== null && isOwnTool(request) ? request : null
}

/**
 * The call of any tool that waits for the person's permission in the conversation, as its check
 * reads it; `null` when none of this identifier waits.
 */
export function pendingCall(
  items: readonly Item[],
  conversationId: string,
  callId: string,
): PermissionRequest | null {
  const state = replay(items)
  const call = state.calls.findLast((it) => it.callId === callId)
  if (call?.permission !== 'pending' || call.result !== 'none' || call.running) return null
  const spec = state.opened?.specs.find(({ name }) => name === call.tool)
  const request: PermissionRequest = {
    conversationId,
    callId,
    tool: call.tool,
    input: call.input,
    mode: call.mode,
    annotations: spec?.annotations ?? {},
    meta: spec?.meta ?? {},
    trust: state.trust,
    at: call.waitingSince ?? new Date(0).toISOString(),
  }
  return request
}

/**
 * The YOLO of the person that would let the next call like this one of one of Wica's own tools pass
 * without asking, as the services decide it; `null` when none would.
 */
export function lastingFor(
  services: Services,
  caller: Caller,
  request: PermissionRequest,
): Promise<Lasting> {
  const kind = kindOfTool(request)
  if (kind !== null) return services.lasting(caller, serviceOf(null, kind, request), request.input)
  const { tool: name, input } = calledTool(request.tool, request.input)
  return services.lasting(caller, name, input)
}

/** Whether a call of an agent may pass, as the services decide it (ADR 0056). */
export async function servicePermission(
  services: Services,
  caller: Caller,
  request: PermissionRequest,
  /** Who a new agent is for, when a sentence of the person accepted it (ADR 0074). */
  agreed: Agreement | null = null,
): Promise<PermissionAnswer> {
  if (request.tool === FIND_TOOLS) return { answer: 'allow', decidedBy: 'wica' }
  const kind = kindOfTool(request)
  if (kind !== null)
    return services.check(caller, serviceOf(null, kind, request), request.input, agreed)
  const earlier =
    request.meta.source === EARLIER.meta?.source ? earlierCall(request.tool, request.input) : null
  const { tool: name, input } = earlier ?? calledTool(request.tool, request.input)
  return services.check(caller, name, input, agreed)
}
