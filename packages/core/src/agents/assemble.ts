// The harness of one agent: its model with its general note, its tools (Wica's own and the
// sources the composition gives, such as the Machines MCP and Connectors), the
// permissions people set for it, and the journal on the sync streams' storage.

import {
  combineTools,
  createHarness,
  type Harness,
  type Item,
  type ModelEvent,
  ModelFailed,
  type ModelPort,
  type PermissionAnswer,
  type PermissionRequest,
  type PermissionsPort,
  PermissionsFailed,
  type PromiseJournal,
  replay,
  type ReasoningLevel,
  ToolFailed,
  type ToolRun,
  type ToolsPort,
  toolsFromPromise,
  type ScriptMode,
} from '@workers-intelligence-commons/harness'
import { askUserTools } from '@workers-intelligence-commons/question-tools'
import { Effect, Stream } from 'effect'
import { type Action, asAgent, type Authorization, type Resource } from '../authz/port.ts'
import { askerOf, type Deciding, harnessAnswer } from '../permissions/port.ts'
import {
  type Agreement,
  isOwnTool,
  kindOfTool,
  type Lasting,
  NOTHING_LASTS,
  type ReadRun,
} from '../services/port.ts'
import { agreedInWords } from './pass.ts'
import type { Result } from '../result.ts'
import { withPinnedMemory } from './compaction.ts'
import { withDefaultReasoning, withSenderReasoning } from './reasoning.ts'
import type { Notifier } from './notifier.ts'
import {
  type AgentStore,
  type Check,
  type CheckKey,
  type Conversation,
  conversationResource,
  type Embeddings,
  isHouse,
  isNewcomer,
  selfOf,
} from './port.ts'
import { HOUSE_INSTRUCTIONS } from './house.ts'
import type { CheckCall, Checks, KeptCalls } from './checks.ts'
import { NEWCOMER_INSTRUCTIONS } from './newcomer.ts'
import { asAsked, isForCard, stampReadFrom } from './asked.ts'
import { NO_TOOL_FOR_CARD } from './wiconseil.ts'
import { agentTools } from './tools.ts'
import type { Shelf } from '../shelf/port.ts'
import { wicamaradeInstructions } from './wicamarade.ts'

/** The model a conversation uses and its thinking level, or why it could not be chosen. */
export type UsedModel =
  | { readonly model: string; readonly reasoning: ReasoningLevel | null }
  | { readonly unavailable: string }

/** The tools of an agent from outside its conversation, with who asked for each of its calls. */
export type ToolSources = (
  agent: Conversation,
  askersOf: (callId: string) => Promise<readonly string[]>,
) => readonly ToolsPort[]

export type AssembleDeps = {
  readonly store: AgentStore
  /** Every journal under its own identifier, for the earlier conversations of a thread. */
  readonly journals?: Pick<PromiseJournal, 'read'>
  readonly notifier: Notifier
  /** What a person is called. */
  readonly personName: (personId: string) => Promise<string>
  /** Gives new data to the page kept from a call (ADR 0073); absent, no page is kept. */
  readonly keptPage?: Shelf['pageData']
  readonly embeddings?: (agent: Conversation) => Embeddings | null
  /** The model an agent calls, with its person's credential and the quotas already around it. */
  readonly model: (agent: Conversation) => ModelPort
  /**
   * The model and thinking level an agent uses when its person's message names none, which the
   * levels of ADR 0065 choose, read before each turn; absent, the agent's own, as it names it.
   */
  readonly chosen?: (agent: Conversation) => Promise<UsedModel>
  /** The other tools of an agent, such as the Machines MCP and the person's Connectors. */
  readonly toolSources: ToolSources
  /**
   * The skills an agent may use, read before each step: their list joins the instructions when
   * the conversation opens, and their tools join the agent's. Absent, agents have no skills.
   */
  readonly skills?: (agent: Conversation) => Promise<AgentSkills>
  /** The services of Wica as the agent's tools, and who answers for them (ADR 0056). */
  readonly services?: AgentServices
  /** The checks of the agents (ADR 0076), built after their tools; absent, agents set none. */
  readonly checks?: () => Checks
  /** The general note of an agent (ADR 0058), which every compaction keeps. */
  readonly generalNote: (agentId: string) => Promise<string>
  /** Runs the scripts an agent calls its tools from (ADR 0104); absent, none can. */
  readonly turnScripts?: ScriptMode
  /** The answers people set, which decide on the calls of Connectors (ADR 0084). */
  readonly permissions: Deciding
  /** How long a call waits for a permission or an awaited outcome before it fails. */
  readonly waitMs?: number
  /**
   * Decides which of its own tools an agent receives. The sources of `toolSources` come already
   * gated.
   */
  readonly authorization: Authorization
}

/** The skills of an agent: their list for the instructions, and the tools that load them. */
export type AgentSkills = { readonly instructions: string; readonly tools: ToolsPort }

/** The services of Wica for each agent, which also check every other tool Wica gives it. */
export type AgentServices = {
  readonly tools: (agent: Conversation, journal: PromiseJournal) => ToolsPort
  /** `tools` with the calls of Wica's own checked by the services, and kept to act once. */
  readonly checked: (agent: Conversation, journal: PromiseJournal, tools: ToolsPort) => ToolsPort
  /** Whether a call of a tool of Wica's own passes. */
  readonly check: (
    agent: Conversation,
    request: PermissionRequest,
    agreed?: Agreement | null,
  ) => Promise<PermissionAnswer>
  /** The lasting answers of the person that would hold for the next call like this one. */
  readonly lasting: (agent: Conversation, request: PermissionRequest) => Promise<Lasting>
  /**
   * Erases what is kept of the conversation's calls: those named, as a rewrite removes them, or
   * every one, as the conversation is erased.
   */
  readonly forget: (
    conversationId: string,
    callIds?: readonly string[],
  ) => Promise<Result<void, { readonly _tag: string }>>
  /** Refuses the call when it still waits for the person, who is asked nothing more about it. */
  readonly refuse: (
    conversationId: string,
    callId: string,
    reason: string,
  ) => Promise<Result<unknown, { readonly _tag: string }>>
  /** `tools` and the services as the functions of a check's script (ADR 0076). */
  readonly scripted: (agent: Conversation, check: Check, tools: ToolsPort) => CheckCall
  /** What is kept of the calls of a check. */
  readonly ofCheck: (check: CheckKey) => KeptCalls
}

const REFUSED: ToolRun = {
  type: 'done',
  output: [{ type: 'text', text: "The agent's person may not use this tool." }],
  isError: true,
}

/**
 * `tools` behind a decision of the authorization: listed and run only while `allowed` holds, so a
 * conversation never sees a tool its person may not use, and a call to one is refused.
 */
export function gatedTools(
  tools: ToolsPort,
  allowed: () => Promise<Result<boolean, { readonly _tag: string }>>,
): ToolsPort {
  const check = Effect.flatMap(Effect.promise(allowed), (answer) =>
    answer.ok
      ? Effect.succeed(answer.value)
      : Effect.fail(new ToolFailed({ message: "Wica's rights could not be read" })),
  )
  return {
    list: (conversationId) =>
      Effect.flatMap(check, (yes) => (yes ? tools.list(conversationId) : Effect.succeed([]))),
    run: (request) =>
      Effect.flatMap(check, (yes) => (yes ? tools.run(request) : Effect.succeed(REFUSED))),
  }
}

/** `tools`, which note in `readFrom` who wrote what each call gave. */
const noting = (tools: ToolsPort, readFrom: Map<string, readonly string[]>): ToolsPort => ({
  ...tools,
  run: (request) =>
    Effect.tap(tools.run(request), (run: ReadRun) =>
      Effect.sync(() => {
        if (run.readFrom !== undefined) readFrom.set(request.callId, run.readFrom)
      }),
    ),
})

/** A model whose every call fails with `reason`, for when Wica could not choose one; it may next time. */
const unavailableModel = (reason: string): ModelPort => ({
  contextSize: 128_000,
  reasoningLevels: [],
  stream: () => Stream.fail(new ModelFailed({ message: reason, retryable: true })),
})

/** Who hears the calls an agent makes to its model. */
export type CallListener = {
  /** The model the calls go to, `<provider>/<model>`, once chosen; `null` when nothing names it. */
  readonly calls: (model: string | null) => void
  /** Receives what the model sends as it arrives. */
  readonly hear: (event: ModelEvent) => void
}

/** `model`, with each event of its responses told to `hear` as it arrives. */
const heard = (model: ModelPort, hear: (event: ModelEvent) => void): ModelPort => ({
  ...model,
  stream: (request) => Stream.tap(model.stream(request), (event) => Effect.sync(() => hear(event))),
})

/** `tools` given to `agent` only when its person may do `action` on `resource`. */
export function toolsFor(
  authorization: Authorization,
  agent: Conversation,
  action: Action,
  resource: Resource,
  tools: ToolsPort,
): ToolsPort {
  return gatedTools(tools, () => authorization.may(asAgent(agent), action, resource))
}

/** Who the agent asks as, whose answers hold for its calls. */
const askerOfAgent = (agent: Conversation) => askerOf(asAgent(agent), agent.organizationId)

/** What holds for a call nobody set an answer for. */
const unsetOf = (request: PermissionRequest) => {
  const kind = kindOfTool(request)
  return kind === 'own' || kind === 'read' ? 'yolo' : 'ask'
}

/**
 * Decides on a call by the answers set alone, as for the tools of Connectors: until one is set, what
 * only reads or is the agent's own goes ahead, and the person agrees to anything else.
 */
export function answeredPermissions(
  permissions: Pick<Deciding, 'decide'>,
  agent: Conversation,
): PermissionsPort {
  return {
    check: (request) =>
      Effect.flatMap(
        Effect.promise(() => permissions.decide(askerOfAgent(agent), request, unsetOf(request))),
        (decided) =>
          decided.ok
            ? Effect.succeed(harnessAnswer(decided.value))
            : Effect.fail(new PermissionsFailed({ message: 'the permissions could not be read' })),
      ),
  }
}

/**
 * The lasting answers of the person that would hold for the next call like `request`, through the
 * same check the call went through (ADR 0096).
 */
export async function lastingPermission(
  deps: Pick<AssembleDeps, 'permissions' | 'services'>,
  agent: Conversation,
  request: PermissionRequest,
): Promise<Lasting> {
  if (isOwnTool(request)) return (await deps.services?.lasting(agent, request)) ?? NOTHING_LASTS
  const { owner: personId } = agent
  const on = await deps.permissions.targetOf(personId, request)
  if (!on.ok) return NOTHING_LASTS
  const holds = async (answer: 'yolo' | 'no') => {
    const decided = await deps.permissions.decide(askerOfAgent(agent), request, unsetOf(request), [
      { level: { kind: 'person', personId }, on: on.value, answer },
    ])
    return decided.ok && decided.value.answer === answer
  }
  // What someone else asked for is agreed to one call at a time (ADR 0082).
  const yolo = (agent.askedBy ?? []).length === 0 && (await holds('yolo'))
  return { yolo: yolo ? on.value : null, no: (await holds('no')) ? on.value : null }
}

/**
 * The services answer for every tool of Wica's own, and the permissions for those of a Connector.
 * Nothing the person wrote allows a call (ADR 0096), but for the new agent they accept in the
 * conversation that makes it (ADR 0074).
 */
function permissionsOf(
  deps: AssembleDeps,
  agent: Conversation,
  read: (id: string) => Promise<readonly Item[]>,
): PermissionsPort {
  const { services } = deps
  const answered = answeredPermissions(deps.permissions, agent)
  const decide = (request: PermissionRequest) =>
    isOwnTool(request) && services
      ? Effect.promise(async () => {
          const items = await read(request.conversationId)
          const agreed = isNewcomer(agent) ? agreedInWords(items, request) : null
          return services.check(asAsked(agent, items, request.callId), request, agreed)
        })
      : answered.check(request)
  // What writes a card reads the words of others (ADR 0107): no call of any tool passes, the ones a
  // script makes included.
  return {
    check: (request) =>
      Effect.flatMap(
        Effect.promise(async () =>
          isForCard(await read(request.conversationId), agent.owner, request.callId),
        ),
        (card) =>
          card
            ? Effect.succeed({ answer: 'deny', reason: NO_TOOL_FOR_CARD, decidedBy: 'wica' })
            : decide(request),
      ),
  }
}

/** `model`, which answers nothing more once `isOver` holds, and costs nothing. */
const until = (model: ModelPort, isOver: () => Promise<boolean>): ModelPort => ({
  ...model,
  stream: (request) =>
    Stream.unwrap(
      Effect.map(Effect.promise(isOver), (over) => (over ? Stream.empty : model.stream(request))),
    ),
})

const noName = () =>
  Promise.reject(new ToolFailed({ message: "The agent's name could not be read" }))
const unnamed: ToolsPort = toolsFromPromise({ list: noName, run: noName })

export function assemble(deps: AssembleDeps): {
  readonly harness: (
    agent: Conversation,
    journal: PromiseJournal,
    listener?: CallListener,
    /** Whether this run is the agent's birth, whose journal opens with the words of a birth. */
    birth?: boolean,
  ) => Promise<Harness>
  readonly model: (agent: Conversation) => Promise<ModelPort>
  /** The tools of the agent, its skills' included, as the script of `check` uses them. */
  readonly toolsInCheck: (
    agent: Conversation,
    journal: PromiseJournal,
    check: Check,
  ) => Promise<ToolsPort>
} {
  /** The model the agent uses now, with the thinking level that goes with it (ADR 0065). */
  const used = async (agent: Conversation, listener?: CallListener): Promise<ModelPort> => {
    if (!deps.chosen) return withDefaultReasoning(deps.model(agent), agent.reasoning)
    const chosen = await deps.chosen(agent)
    if ('unavailable' in chosen) return unavailableModel(chosen.unavailable)
    listener?.calls(chosen.model)
    const port = deps.model(
      chosen.model === agent.model ? agent : { ...agent, model: chosen.model },
    )
    return withDefaultReasoning(port, chosen.reasoning)
  }
  /**
   * The name of the agent, which a seat takes from the agent it runs as (ADR 0057); `null` when the
   * storage fails.
   */
  const nameOf = async (agent: Conversation): Promise<string | null> => {
    if (agent.place?.kind !== 'seat') return agent.title
    const self = await deps.store.conversation(agent.place.agent)
    if (!self.ok) return null
    return self.value?.title ?? agent.title
  }
  /** Whether the conversation `id` made the agent it was for (ADR 0074). */
  const isOver = async (id: string): Promise<boolean> => {
    const found = await deps.store.conversation(id)
    const place = found.ok ? found.value?.place : null
    return place?.kind === 'newcomer' && place.made !== null
  }
  const model = async (agent: Conversation, listener?: CallListener) =>
    withPinnedMemory(await used(agent, listener), () => deps.generalNote(selfOf(agent)))

  /** Every tool of the agent besides those of its skills; in a script, those of `check`. */
  const toolsOf = (
    agent: Conversation,
    journal: PromiseJournal,
    name: string | null,
    check?: Check,
  ): ToolsPort => {
    const readJournal = (id: string): Promise<readonly Item[]> => journal.read(id)
    const checks = agent.agent === null ? undefined : deps.checks?.()
    const trust = async (): Promise<Check['trust']> =>
      check?.trust ??
      (replay(await readJournal(agent.id)).trust === 'untrusted' ? 'untrusted' : 'known')
    /** The agent's own tools, for those who asked for one call, which may not be the turn's. */
    const ownFor = (asked: Conversation) =>
      agentTools(asked, {
        store: deps.store,
        readJournal,
        ...(deps.journals ? { readJournalAt: (id: string) => deps.journals!.read(id) } : {}),
        notifier: deps.notifier,
        personName: deps.personName,
        ...(deps.embeddings ? { embeddings: deps.embeddings } : {}),
        ...(deps.keptPage ? { keptPage: deps.keptPage } : {}),
        ...(checks
          ? {
              checks: {
                ...checks.forAgent(asked, trust, check !== undefined),
                cancel: (id: string) => checks.cancel(agent.id, id),
              },
            }
          : {}),
      })
    const own = toolsFromPromise({
      ...ownFor(agent),
      async run(request, signal) {
        const items = await readJournal(agent.id)
        return ownFor(asAsked(agent, items, request.callId)).run(request, signal)
      },
    })
    /** Who began the turn of a call, for the sources that keep what it leaves running. */
    const askersOf = async (callId: string) =>
      asAsked(agent, await readJournal(agent.id), callId).begunBy ?? []
    const gate = (action: Action, resource: Resource, port: ToolsPort) =>
      toolsFor(deps.authorization, agent, action, resource, port)
    const itself = conversationResource(agent)
    const ownTools = [gate('agent.tools', itself, askUserTools)]
    // The conversation that makes a new agent only asks, and makes it (ADR 0074).
    const newcomer = isNewcomer(agent)
    if (!newcomer) ownTools.unshift(gate('agent.tools', itself, own))
    if (deps.services)
      ownTools.push(gate('agent.tools', itself, deps.services.tools(agent, journal)))
    // Without the name, the tools fail to list, so the conversation opens later rather than now
    // for an agent without one.
    if (name === null) ownTools.push(unnamed)
    return combineTools(...ownTools, ...(newcomer ? [] : deps.toolSources(agent, askersOf)))
  }

  return {
    model,
    async toolsInCheck(agent, journal, check) {
      const skills = await deps.skills?.(agent)
      const tools = toolsOf(agent, journal, agent.title, check)
      return skills ? combineTools(tools, skills.tools) : tools
    },
    async harness(agent, journal, listener, birth = false) {
      // A birth only writes the agent's instructions, whose skill its own instructions hold.
      const newcomer = isNewcomer(agent)
      const skills = deps.skills && !birth && !newcomer ? await deps.skills(agent) : undefined
      const readJournal = (id: string): Promise<readonly Item[]> => journal.read(id)
      const name = await nameOf(agent)
      const tools = toolsOf(agent, journal, name)
      /** Who wrote what each call gave, which its result keeps as it is written. */
      const readFrom = new Map<string, readonly string[]>()
      const checked = (port: ToolsPort) =>
        noting(deps.services ? deps.services.checked(agent, journal, port) : port, readFrom)
      const instructions = [
        isHouse(agent) ? HOUSE_INSTRUCTIONS : '',
        newcomer ? NEWCOMER_INSTRUCTIONS : '',
        agent.agent === null ? '' : wicamaradeInstructions(name ?? '', birth),
        agent.instructions,
      ]
        .filter(Boolean)
        .join('\n\n')
      const answering = await model(agent, listener)
      // It is over once its agent is made, and whoever pays pays for nothing after that.
      const port = newcomer ? until(answering, () => isOver(agent.id)) : answering
      return createHarness({
        model: withSenderReasoning(listener === undefined ? port : heard(port, listener.hear), () =>
          readJournal(agent.id),
        ),
        tools: checked(tools),
        permissions: permissionsOf(deps, agent, readJournal),
        journal: {
          read: readJournal,
          setMeta: (id, itemId, meta) => journal.setMeta(id, itemId, meta),
          append: (id, expectedLast, items) =>
            journal.append(id, expectedLast, stampReadFrom(items, readFrom)),
        },
        instructions,
        ...(skills
          ? { skills: { instructions: skills.instructions, tools: checked(skills.tools) } }
          : {}),
        toolMode: agent.toolMode,
        ...(deps.turnScripts ? { script: deps.turnScripts } : {}),
        freeText: 'direct',
        // One model call per call to `send`, so Wica acts between two of them.
        limits: { modelCalls: 1, ...(deps.waitMs === undefined ? {} : { waitMs: deps.waitMs }) },
      })
    },
  }
}
