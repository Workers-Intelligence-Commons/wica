// What a person does with their agents and conversations, as services (ADR 0014, 0023, 0027, 0033,
// 0040, 0056). A conversation, with an agent or none, takes the same calls. What an agent is given is
// a permission, so another agent only proposes to change it.

import { languageAsked, type Say, sayIn } from '../texts/port.ts'
import { type Item, REASONING_LEVELS } from '@workers-intelligence-commons/harness'
import {
  type AgentResourcesView,
  type ChannelNowView,
  type ConversationEntry,
  type GrantableSkillView,
  type GrantableView,
  type LastingView,
  type AgentView,
  type ListedAgentView,
  SEEN_ALONE_MAX,
  SEEN_MARKS_MAX,
  type SeenMark,
  type SendBody,
  type ShownCall,
  SOURCE_LANGUAGE,
  type Stopper,
} from '@workers-intelligence-commons/wica-client/api'
import { conversationStream, journalOf } from '@workers-intelligence-commons/wica-client/protocol'
import { isEditor, isInterface, type Principal } from '../auth/port.ts'
import {
  type Action,
  type Authorization,
  EVERY_GRANT,
  type GrantedKind,
  GRANTED_KINDS,
  type Grants,
  grantsGive,
  type Rights,
  rightsOf,
  askersFor,
  begunIn,
  isRepeated,
  readIn,
  asPerson,
  union,
} from '../authz/port.ts'
import type { ModelAccess } from '../models/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { placeOf } from '../permissions/port.ts'
import type { Result } from '../result.ts'
import {
  chosenBy,
  inList,
  type Agreement,
  type Answered,
  type CallOrigin,
  canonical,
  type Decision,
  flag,
  idOf,
  type Input,
  list,
  NOTHING,
  number,
  nameOnly,
  object,
  oneOf,
  quoted,
  quotedAmong,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  Waiting,
  WithSecret,
  writtenBy as wordsBy,
} from '../services/port.ts'
import type { SkillText } from '../skills/port.ts'
import { waitingSeenBy } from '../services/port.ts'
import type { SyncLog } from '../sync/port.ts'
import { answerState, waitingCalls } from './answer.ts'
import { askedForCall, writersIn } from './asked.ts'
import {
  readAnswer,
  readCap,
  readConversationPatch,
  readDecision,
  readEdit,
  readGrants,
  readNewAgent,
  readNewConversation,
  readNotificationDevice,
  readNotificationSettings,
  readPatch,
  readRestore,
  readSend,
  readTimer,
  readToolAnswer,
  readWakeLimit,
} from './bodies.ts'
import {
  type StillHolds,
  type Maker,
  type AgentFailure,
  type Agents,
  type Check,
  type Conversation,
  currentJournal,
  isNewcomer,
  type NewAgent,
  type Saw,
  type Sender,
  conversationResource,
  type GivenNotificationSettings,
  type Timer,
  isDevice,
} from './port.ts'
import { unshown, wroteToSheet } from './newcomer.ts'
import { agentRefusal, readableBy, reachAgentOf, reachOf } from './reach.ts'
import { openInEditor } from './wakes.ts'
import { type Sight, shownInput } from './shown.ts'
import {
  agentView,
  conversationView,
  itemView,
  notificationSettingsView,
  timerMoment,
  checkView,
  timerView,
} from './views.ts'

/**
 * Who a stop is said to come from (ADR 0060): the agent that called, which may stop only what it
 * made (ADR 0057), or else the person, for whom the interface, an editor or a program acts.
 */
const stopperOf = (principal: Principal): Stopper =>
  principal.kind === 'agent' ? { kind: 'agent', agentId: principal.agentId } : { kind: 'person' }

export type AgentServicesOptions = {
  readonly authorization: Authorization
  readonly orgs: Pick<OrgStore, 'viewer' | 'organization'>
  readonly agents: Agents
  /** Whether what a caller acts with still holds; absent, it always does. */
  readonly stillHolds?: (principal: Principal) => ReturnType<StillHolds>
  /** Whether a message's model is one its conversation's access reaches, and which one answers. */
  readonly models: Pick<ModelAccess, 'reaches' | 'chosen' | 'models'>
  /** Whether this is a Wica of one person, whose limits hold for every key. */
  readonly alone: boolean
  /** Who pays for the agent's next call, where no organization does; `null` when that cannot be read. */
  readonly paidBy: (agent: Conversation) => Promise<'owner' | 'instance' | 'someone' | null>
  readonly log: Pick<SyncLog, 'snapshot'>
  /** What Wica hides in the calls of a conversation, which a waiting call is read without. */
  readonly sight: (conversation: Conversation) => Promise<Result<Sight, { readonly _tag: string }>>
  /** Whether the person was told what YOLO means, which Wica says once (ADR 0084). */
  readonly warned: (personId: string) => Promise<Result<boolean, { readonly _tag: string }>>
  /** Those of these agents of the person that go ahead without asking. */
  readonly yolo: (
    personId: string,
    agents: readonly Conversation[],
  ) => Promise<Result<ReadonlySet<string>, { readonly _tag: string }>>
  /** The skills of someone else whose new text waits for the person, by agent (ADR 0082). */
  readonly newTexts: (
    agentIds: readonly string[],
  ) => Promise<Result<ReadonlyMap<string, readonly string[]>, { readonly _tag: string }>>
  /** What was accepted of each skill of someone else that the agent has (ADR 0082). */
  readonly accepted: (
    agentId: string,
  ) => Promise<Result<ReadonlyMap<string, SkillText>, { readonly _tag: string }>>
  /** What a person may give their agents, of each kind. */
  readonly grantable: (
    personId: string,
  ) => Promise<Result<AgentResourcesView, { readonly _tag: string }>>
  /**
   * Keeps the person's answer to a call of one of Wica's own tools that waits for it, or returns
   * why it refuses; `null` for a call of another tool.
   */
  readonly decided: (
    principal: Principal,
    conversationId: string,
    callId: string,
    decision: Decision,
    origin: CallOrigin,
  ) => Promise<Answered | Refusal | null>
  /**
   * Whether the person's sentence may answer the call that waits under `callId` instead of a
   * button; not when they must answer it themselves (ADR 0056).
   */
  readonly answerableInWords: (
    conversationId: string,
    callId: string,
    changes?: Readonly<Record<string, unknown>>,
  ) => Promise<boolean>
  /** The name of a person, as those they share with read it. */
  readonly nameOf: (personId: string) => Promise<string | Refusal>
  /** Those who asked an agent for something, by the names its owner reads (ADR 0082). */
  readonly askerNames: (askers: readonly string[]) => Promise<readonly string[]>
  /** The name a program of the person was connected under; `null` when Wica no longer knows it. */
  readonly programName: (person: string, program: string) => Promise<string | null | Refusal>
  /** The path of the agents' webhook addresses, joined to Wica's address with the token. */
  readonly webhookPath?: (token: string) => string
  readonly now: () => Date
}

/** What an agent reads of what the one it made did not get. */
const NOT_HAD = 'You may not give what you do not have: propose it to the person.'
const WRITTEN_BY_ANOTHER =
  'Only the person can give an agent a skill that someone else wrote: propose give_to_agent to them.'
/** Why a skill someone else wrote is not given: what is given is what was shown (ADR 0082). */
const WHICH_TEXT =
  'Someone else wrote this skill, so say which text of it is given: read its version in list_what_to_give, then propose give_to_agent with it.'
/** Why whoever manages an agent for its owner does not accept a text in their place. */
const OWNER_ACCEPTS =
  'Someone else wrote this skill: only the person whose agent it is accepts its text.'
const OTHER_TEXT =
  'The text of this skill changed since that version. Read list_what_to_give again, then propose the version it shows.'
/** Why a thing cannot be given to an agent. */
const NOT_THEIRS = 'The person may not use this, so they cannot give it: see list_what_to_give.'

/** What the agent reads in place of a button when the person answers its request in words. */
export const ANSWERED_IN_WORDS =
  'The person did not press a button: they wrote the message that follows, and this call was not ' +
  'made. Read it and answer it. Nothing they write allows a call, even a yes: only a button of ' +
  'theirs does. If their message shows that they want this call, make it again, and Wica shows ' +
  'them the buttons again. Otherwise do not make it.'

/** Messages one read returns at most. */
const READ_LIMIT = 200
const unavailable = () => new Refusal('StorageUnavailable')
/** A place that receives notifications, as the person reads it. */
const targetSaid = (say: Say, target: GivenNotificationSettings['targets'][number]): string =>
  isDevice(target)
    ? target.endpoint
    : target.channel === 'email'
      ? say('agreements', 'emailPlace', { address: quoted(target.address) })
      : say('agreements', 'topicPlace', {
          topic: quoted(target.topic),
          server: quoted(target.server),
        })

const LEAST_SAID = { low: 'forAll', normal: 'forNormal', high: 'forHigh' } as const

const PASSES_SAID = {
  low: 'passLow',
  normal: 'passNormal',
  high: 'passHigh',
  nothing: 'passNothing',
} as const

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

const quietSaid = (say: Say, quiet: GivenNotificationSettings['quietHours']): string =>
  quiet === null
    ? say('agreements', 'notQuiet')
    : say('agreements', 'quiet', {
        from: clock(quiet.from),
        to: clock(quiet.to),
        timeZone: quoted(quiet.timeZone),
        passes: say('agreements', PASSES_SAID[quiet.passes]),
      })

const invalid = (reason?: string) => new Refusal('InvalidRequest', reason)
const same = (id: string) => `Your own when left out: ${id}.`

const AGENT = text(`The id of the agent, from list_agents. ${same('the agent that calls')}`)
const CONVERSATION = text(
  `The id of the conversation or of the agent. ${same('the conversation that calls')}`,
)
const MODEL = text('The model, from list_models, such as anthropic/claude.')
const REASONING = oneOf(REASONING_LEVELS, 'How much the model thinks.')
const MESSAGE = {
  text: text('The message.'),
  parts: list({ type: 'object' }, 'The message as parts, in place of `text`, to send files.'),
  model: MODEL,
  reasoning: REASONING,
  id: text('An identifier of the message: sent again under it, it is delivered once.'),
}
const GRANTS = {
  connectors: list(
    { type: 'string' },
    'The services (Connectors) it uses, by id; none if left out.',
  ),
  machines: {
    type: ['array', 'null'],
    items: { type: 'string' },
    description: 'The machines it uses, by id; null for every one the person may use.',
  },
  skills: {
    type: ['array', 'null'],
    items: { type: 'string' },
    description:
      'The skills it uses, by id; null for every one the person may use, but those someone else shares with them, which are given one by one.',
  },
  models: {
    type: ['array', 'null'],
    items: { type: 'string' },
    description: 'The accesses to models it uses, by id; null for every one the person may use.',
  },
}
const NEW_AGENT = {
  name: text('Its name, which no other agent of the person has.'),
  model: MODEL,
  organizationId: text('The organization it works and spends for; the person when left out.'),
  toolMode: oneOf(
    ['fixed', 'open', 'script'],
    'How it calls its tools: as they were when its conversation began, by searching them, or from scripts. Leave it out unless the person asks.',
  ),
  ...GRANTS,
}

/** The field of the API that holds what an agent is given of a kind, and what people call one. */
const KINDS: Readonly<
  Record<GrantedKind, { readonly field: keyof AgentResourcesView; readonly use: Action }>
> = {
  connector: { field: 'connectors', use: 'connector.use' },
  machine: { field: 'machines', use: 'machine.use' },
  skill: { field: 'skills', use: 'skill.use' },
  model: { field: 'models', use: 'model.use' },
}
const isKind = (value: unknown): value is GrantedKind =>
  (GRANTED_KINDS as readonly unknown[]).includes(value)

/** The identifiers a list of the input holds, or `undefined` for no list. */
const idsIn = (field: unknown) =>
  Array.isArray(field) ? field.filter((a): a is string => typeof a === 'string') : undefined

/** What a call gives back, once the agents module did it. */
const given = async <T>(
  result: Promise<Result<T, AgentFailure>>,
  view: (value: T) => unknown = () => null,
) => {
  const done = await result
  return done.ok ? view(done.value) : agentRefusal(done.failure)
}

const isPlace = (place: unknown) => Number.isSafeInteger(place) && (place as number) >= 0

/** Whether what was sent is a mark of what was seen, whose places are places of a journal. */
const isSeenMark = (sent: unknown): sent is SeenMark => {
  if (typeof sent !== 'object' || sent === null) return false
  const { journal, upTo, alone } = sent as Partial<SeenMark>
  return (
    typeof journal === 'string' &&
    isPlace(upTo) &&
    Array.isArray(alone) &&
    alone.length <= SEEN_ALONE_MAX &&
    alone.every(isPlace)
  )
}

/** Whether the agent that calls names its own conversation. */
const itself =
  (field: 'agent' | 'conversation') =>
  async ({ principal }: ServiceCall, input: Input) =>
    principal.kind === 'agent' && (input[field] ?? principal.agentId) === principal.agentId

/** A message of the input, given as one text or as parts. */
const messageIn = ({ text: said, parts, ...rest }: Input): SendBody | null =>
  readSend({
    ...rest,
    parts: parts ?? (typeof said === 'string' && said !== '' ? [{ type: 'text', text: said }] : []),
  })

const itemOf = (items: readonly GrantableSkillView[], id: string) =>
  items.find((item) => item.id === id)

/** The lists of a call, each under its kind. */
const grantsIn = (lists: NonNullable<ReturnType<typeof readGrants>>) =>
  Object.fromEntries(
    GRANTED_KINDS.flatMap((kind) => {
      const ids = lists[KINDS[kind].field]
      return ids === undefined ? [] : [[kind, ids]]
    }),
  ) as Partial<Grants>

/**
 * Whether the agent has the thing, which is `item` when its owner may use it now: having every one
 * of a kind gives no other, since what comes later was never shown to the person.
 */
const has = (
  { grants }: Pick<Conversation, 'grants'>,
  kind: GrantedKind,
  id: string,
  item: GrantableSkillView | undefined,
) =>
  item === undefined
    ? (grants[kind] ?? (kind === 'skill' ? grants.shared : undefined))?.includes(id) === true
    : grantsGive(grants, kind, id, kind === 'skill' && item.shared !== undefined)

/** What the person reads of a skill someone else wrote, before they give it (ADR 0082). */
const writtenBy = (
  agent: Pick<Conversation, 'title'>,
  item: GrantableSkillView | undefined,
  say: Say,
): string =>
  item?.shared === undefined
    ? ''
    : ` ${say('agreements', 'writtenBy', {
        agent: quoted(agent.title),
        skill: quoted(item.name),
        who:
          item.shared.by.username === null
            ? quoted(item.shared.by.name)
            : `@${item.shared.by.username}`,
        description: quoted(item.shared.description),
      })}`

/** The things, where each skill of someone else has the name that was accepted (ADR 0082). */
const knownAs = (
  items: readonly GrantableView[],
  accepted: ReadonlyMap<string, SkillText>,
): readonly GrantableView[] => [
  ...items.filter(({ id }) => !accepted.has(id)),
  ...[...accepted].map(([id, { name }]) => ({ id, name })),
]

const withNewTexts = (
  view: AgentView,
  newer: ReadonlyMap<string, readonly string[]>,
): AgentView => {
  const skills = newer.get(view.id)
  return skills === undefined ? view : { ...view, newSkillTexts: skills }
}

const nameOf = (items: readonly GrantableView[], id: string) =>
  quotedAmong(items.find((item) => item.id === id) ?? { id, name: id }, items)

/**
 * Who makes a conversation with a call, whose limits it starts with (ADR 0084); `undefined` for the
 * person, in Wica's interface or in their editor.
 */
export const makerWith =
  (denyOwn: Rights['denyOwn']) =>
  async (principal: Principal): Promise<Maker | undefined | Refusal> => {
    if (principal.kind === 'agent') return { kind: 'agent', conversationId: principal.agentId }
    if (isInterface(principal) || isEditor(principal)) return undefined
    let grants: Grants = EVERY_GRANT
    for (const kind of GRANTED_KINDS) {
      const refused = await denyOwn(principal, KINDS[kind].use)
      if (refused?.error === 'StorageUnavailable') return refused
      // Talking to an agent uses its model, so a program that may talk needs no right of its own.
      const talks = kind === 'model' && (await denyOwn(principal, 'conversation.talk')) === null
      if (refused && !talks) grants = { ...grants, [kind]: [] }
    }
    return { kind: 'program', program: principal.program, grants }
  }

export function agentServices(options: AgentServicesOptions): readonly Service[] {
  const { agents, authorization, log } = options
  /** The name of who asked for a timer or a check, when that is not the owner of the agent. */
  const askerOf = async ({ askedBy }: { readonly askedBy: string | null }) =>
    askedBy === null ? null : ((await options.askerNames([askedBy]))[0] ?? null)
  const timerSeen = async (timer: Timer) => timerView(timer, await askerOf(timer))
  const webhookPath = options.webhookPath ?? ((token) => `/agents/hooks/${token}`)
  const { denyOwn, may } = rightsOf(authorization, options.orgs)
  const { stillHolds } = options
  const stillOf = (principal: Principal) => stillHolds && (() => stillHolds(principal))

  /**
   * Who writes through a call: an agent, with the trust of what it acts on, or a program, under the
   * name the person knows it by, or someone the conversation is shared with; nobody when it is its
   * owner in Wica's interface.
   */
  const senderOf = async (
    { principal, trust }: ServiceCall,
    conversation: Pick<Conversation, 'owner'>,
  ): Promise<{ readonly from?: Sender } | Refusal> => {
    if (principal.kind === 'agent')
      return {
        from: {
          kind: 'agent',
          agentId: principal.agentId,
          trust: (await trust?.()) === 'untrusted' ? 'untrusted' : 'known',
          askedBy: union(begunIn(principal), [principal.personId]).filter(
            (id) => id !== conversation.owner,
          ),
          readFrom: readIn(principal).filter((id) => id !== conversation.owner),
        },
      }
    // What someone else says is never taken for the words of the conversation's owner.
    if (principal.personId !== conversation.owner) {
      const name = await options.nameOf(principal.personId)
      return name instanceof Refusal
        ? name
        : { from: { kind: 'someone', personId: principal.personId, name } }
    }
    if (isInterface(principal)) return {}
    if (isEditor(principal)) return { from: { kind: 'editor' } }
    const name =
      principal.program === undefined
        ? null
        : await options.programName(principal.personId, principal.program)
    return name instanceof Refusal ? name : { from: { kind: 'program', name } }
  }
  const reach = reachOf(agents, { may })
  const reachAgent = reachAgentOf(reach)
  /** The same for an agent to write to, which another place may keep (ADR 0082). */
  const reachWritten = reachAgentOf(reachOf({ find: agents.look }, { may }))

  /** The right of a service on the conversation, or the agent, that its call names. */
  const on = (action: Action) => async (call: ServiceCall, input: Input) => {
    const found = await reach(call.principal, input.conversation, action)
    return found instanceof Refusal ? found : null
  }
  const onAgent = (action: Action) => async (call: ServiceCall, input: Input) => {
    const found = await reachAgent(call.principal, input.agent, action)
    return found instanceof Refusal ? found : null
  }
  /** Runs `act` on the conversation once its caller may do `action` on it. */
  const withConversation =
    <A>(action: Action, act: (it: Conversation, call: ServiceCall, input: Input) => Promise<A>) =>
    async (call: ServiceCall, input: Input) => {
      const found = await reach(call.principal, input.conversation, action)
      return found instanceof Refusal ? found : act(found, call, input)
    }
  /** The same, for what is said in it: an agent reads only the conversations it belongs to. */
  const withWords =
    <A>(act: (it: Conversation, call: ServiceCall, input: Input) => Promise<A>) =>
    async (call: ServiceCall, input: Input) => {
      const { principal } = call
      const found = await reach(principal, input.conversation, 'conversation.see')
      if (found instanceof Refusal) return found
      return principal.kind === 'agent' && !readableBy(principal.agentId, found)
        ? new Refusal('Forbidden', 'An agent reads only the conversations it belongs to.')
        : act(found, call, input)
    }
  /**
   * Whether the conversation holds answers of a Wiconseil that the agent may not read (ADR 0107): the
   * Wiconseil itself, or the seat of another agent there.
   */
  const answersApart = async (principal: Principal, conversation: Conversation) => {
    if (principal.kind !== 'agent' || readableBy(principal.agentId, conversation)) return false
    const { place } = conversation
    const found = place?.kind === 'seat' ? await agents.find(place.channel) : null
    const channel = found === null ? place : found.ok ? found.value?.place : null
    return channel?.kind === 'channel' && channel.wiconseil !== undefined
  }
  const withAgent =
    <A>(action: Action, act: (it: Conversation, call: ServiceCall, input: Input) => Promise<A>) =>
    async (call: ServiceCall, input: Input) => {
      const found = await reachAgent(call.principal, input.agent, action)
      return found instanceof Refusal ? found : act(found, call, input)
    }

  /**
   * Whether the agent that calls names an agent it made, whose work it gave (ADR 0057): it talks to
   * it, stops and resumes its work, and puts it away without asking.
   */
  /** Whether the agent is in the channel the input names. */
  const inChannel = async (agentId: string, input: Input) => {
    const found = await agents.find(idOf(input.conversation))
    const place = found.ok ? found.value?.place : null
    return place?.kind === 'channel' && place.members.includes(agentId)
  }
  const madeByCaller =
    (field: 'agent' | 'conversation') =>
    async ({ principal }: ServiceCall, input: Input) => {
      if (principal.kind !== 'agent') return false
      const found = await agents.find(idOf(input[field]))
      return found.ok && found.value?.madeBy === principal.agentId
    }

  // -------------------------------------------------------------------------------------------
  // Messages

  /** The conversation's messages and what its agent did, in order. */
  const entriesOf = async (conversation: Conversation): Promise<ConversationEntry[] | null> => {
    const snapshot = await log.snapshot(conversationStream(currentJournal(conversation)))
    return snapshot.ok
      ? snapshot.value.entries
          .map((entry) => entry.value as unknown as ConversationEntry)
          .toSorted((a, b) => a.seq - b.seq)
      : null
  }

  /** `null` when the model is one the conversation's access reaches, or the refusal. */
  const unreachable = async (conversation: Conversation, model: string | undefined) => {
    if (model === undefined) return null
    const reached = await options.models.reaches(conversation, model)
    if (!reached.ok) return unavailable()
    return reached.value
      ? null
      : new Refusal('NotOffered', 'No access you have reaches this model: pick another one.')
  }

  /**
   * Whether the caller chooses the model that answers in the conversation: its owner, whatever they
   * write through, and whoever may manage it, since its owner's access pays for the choice (ADR
   * 0082); `null` when that cannot be read.
   */
  const choosesModel = async (principal: Principal, conversation: Conversation) =>
    principal.kind === 'person' && principal.personId === conversation.owner
      ? true
      : may(principal, 'conversation.manage', conversationResource(conversation))

  /** Why the caller may not choose the model, or its thinking level, as they do; `null` if they may. */
  const refusedChoice = async (
    { principal }: ServiceCall,
    conversation: Conversation,
    { model, reasoning }: Pick<SendBody, 'model' | 'reasoning'>,
  ) => {
    if (model === undefined && reasoning === undefined) return null
    const chooses = await choosesModel(principal, conversation)
    if (chooses === null) return unavailable()
    return chooses
      ? unreachable(conversation, model)
      : new Refusal(
          'Forbidden',
          'Only those who manage it choose its model and how much it thinks: send this without them.',
        )
  }

  /** What answers in the conversation, for someone who does not choose it; `null` when unknown. */
  const answeringModel = async (conversation: Conversation) => {
    const { owner, organizationId } = conversation
    const [chosen, reached] = await Promise.all([
      options.models.chosen(conversation),
      options.models.models({
        principal: asPerson(owner),
        agent: conversation,
        ...(organizationId === null ? {} : { organizationId }),
      }),
    ])
    const found =
      chosen.ok && reached.ok && reached.value.models.find((it) => it.id === chosen.value.model)
    if (!chosen.ok || !found) return null
    const { id, name, provider, reasoningLevels } = found
    return { id, name, provider, reasoningLevels, reasoning: chosen.value.reasoning }
  }

  /** Why someone without an account yet may not do this; `null` for anyone else. */
  const refusedToGuests = async (person: string) => {
    const guest = await authorization.isGuest(person)
    if (!guest.ok) return unavailable()
    return guest.value ? new Refusal('Forbidden') : null
  }

  /**
   * Why the person cannot answer an agent from their editor: it shows only the conversation they
   * write in there (ADR 0056). `null` when they can, and for everyone who is not in an editor.
   */
  const elsewhere = async ({ principal }: ServiceCall, conversation: Conversation) => {
    if (!isEditor(principal)) return null
    const entries = await entriesOf(conversation)
    if (entries === null) return unavailable()
    return openInEditor(entries.map(({ item }) => item))
      ? null
      : new Refusal(
          'Forbidden',
          'Answer this one in Wica, or write in this conversation here first.',
        )
  }

  /**
   * Why the person cannot allow this call from their editor: the editor never receives what Wica
   * hides of a call, and the person must see everything they allow (ADR 0060). `null` when they
   * can, and for everyone who is not in an editor.
   */
  const blind = async (
    { principal }: ServiceCall,
    conversation: Conversation,
    { callId, decision }: { callId: string; decision: { answer: string } },
  ) => {
    if (!isEditor(principal) || decision.answer !== 'allow') return null
    const found = await agents.waitingInput(conversation.owner, conversation.id, callId)
    if (!found.ok) return agentRefusal(found.failure)
    if (found.value === null) return null
    const sight = await options.sight(conversation)
    if (!sight.ok) return unavailable()
    const { input, tool } = found.value
    return JSON.stringify(shownInput(tool, input, sight.value)) !== JSON.stringify(input)
      ? new Refusal('Forbidden', 'Answer this one in Wica.')
      : null
  }

  /** Whether the caller is one of those who agree to what the agent asks. */
  const approves = async ({ principal }: ServiceCall, conversation: Conversation) =>
    (await may(principal, 'conversation.approve', conversationResource(conversation))) === true

  /** `makes`: the caller just made the conversation, and so chooses the model it begins with. */
  const send = async (
    call: ServiceCall,
    conversation: Conversation,
    message: SendBody,
    { makes = false } = {},
  ) => {
    const { parts, reasoning, id, model, step, as, again, seen } = message
    // The session changed since the person wrote it (ADR 0105).
    if (as !== undefined && as !== call.person) return new Refusal('Unauthenticated')
    if (id !== undefined && again) {
      const taken = await agents.hasMessage(conversation.owner, conversation.id, id)
      if (!taken.ok) return agentRefusal(taken.failure)
      // What waits for the person now may have come after it, so its words answer nothing again.
      if (taken.value) return { sent: true, after: 0 }
    }
    const refused = await (makes
      ? unreachable(conversation, message.model)
      : refusedChoice(call, conversation, message))
    if (refused) return refused
    const writer = conversation.sheet?.steps.find((it) => it.id === step)?.by
    // The interface reads the conversation's stream, so only the others need the place to read from.
    const before = isInterface(call.principal) ? [] : await entriesOf(conversation)
    if (before === null) return unavailable()
    const sender = await senderOf(call, conversation)
    if (sender instanceof Refusal) return sender
    const sent = await agents.send(conversation.owner, conversation.id, parts, {
      reasoning,
      actionId: id,
      model,
      seen,
      ...sender,
      ...(writer?.kind === 'person' && writer.id !== call.person ? { askedBy: [writer.id] } : {}),
    })
    if (!sent.ok) return agentRefusal(sent.failure)
    // A person who writes while a request waits for them answers it with their sentence.
    if (isInterface(call.principal)) await answerWithWords(call, conversation, message)
    return { sent: true, after: before.at(-1)?.seq ?? 0 }
  }

  /**
   * The person's sentence ends the wait of the request that waits for them: the call is not made, the
   * agent reads the sentence, and the same call made again asks again (ADR 0096). A request the
   * person must answer themselves keeps waiting. Where this cannot be done, the sentence stays a
   * message and the request keeps waiting, so nothing is lost. So does what began to wait after
   * the last items its writer had `seen` (ADR 0105).
   */
  const answerWithWords = async (
    call: ServiceCall,
    conversation: Conversation,
    { parts, answers, seen }: SendBody,
  ) => {
    // In a channel, the requests wait in the seats of its Wicamarades: the sentence answers those
    // of the seat it is for (ADR 0096).
    if (conversation.place?.kind === 'channel') {
      const seats = await agents.seatsAnswered(
        conversation.owner,
        conversation.id,
        parts,
        call.person,
        seen,
      )
      if (!seats.ok) return
      for (const id of seats.value) {
        const seat = await agents.find(id)
        if (!seat.ok) continue
        if (seat.value === null) await agents.answerAway(id, call.person, seen)
        else if (await approves(call, seat.value)) await answerIn(call, seat.value, seen)
      }
      return
    }
    if (await approves(call, conversation)) await answerIn(call, conversation, seen, answers)
  }

  /**
   * Whether the sheet of the new agent shows now what the person was shown as they answered it:
   * the same call, for the same payer (ADR 0074).
   */
  const isCurrent = async (it: Conversation, callId: string, shown: ShownCall | undefined) => {
    const [found, waits] = [
      await agents.find(it.id),
      await agents.waitingInput(it.owner, it.id, callId),
    ]
    if (!found.ok || !waits.ok) return unavailable()
    if (waits.value === null) return false
    // The page receives the call with the secrets Wica hides, until the person asks for them.
    const sight = await options.sight(it)
    if (!sight.ok) return unavailable()
    const { tool, input } = waits.value
    const showed = shown && canonical(shown.input)
    return (
      shown !== undefined &&
      found.value !== null &&
      shown.organizationId === found.value.organizationId &&
      (showed === canonical(input) || showed === canonical(shownInput(tool, input, sight.value)))
    )
  }

  /** What the person saw as they wrote in front of the sheet, `null` when it is not so any more. */
  const sawOf = async (
    it: Conversation,
    callId: string,
    answers: SendBody['answers'],
  ): Promise<Saw | null> => {
    if (answers?.callId !== callId) return null
    const { shown, changes } = answers
    if ((await isCurrent(it, callId, shown)) !== true) return null
    if (changes && !(await options.answerableInWords(it.id, callId, changes))) return null
    const { organizationId } = shown
    return { organizationId, ...(changes ? { changes } : {}) }
  }

  const answerIn = async (
    call: ServiceCall,
    conversation: Conversation,
    seen: SendBody['seen'],
    answers?: SendBody['answers'],
  ) => {
    const entries = await entriesOf(conversation)
    if (entries === null) return
    const items = entries.map(({ item }) => item)
    for (const { callId } of waitingCalls(items, seen)) {
      if (!(await options.answerableInWords(conversation.id, callId))) continue
      const saw = isNewcomer(conversation) ? await sawOf(conversation, callId, answers) : null
      const reason = !isNewcomer(conversation)
        ? ANSWERED_IN_WORDS
        : wroteToSheet(saw !== null, saw?.changes)
      const decision = { answer: 'deny', reason } as const
      const { address, request } = call
      const kept = await options.decided(call.principal, conversation.id, callId, decision, {
        ...(address ? { address } : {}),
        ...(request ? { request } : {}),
      })
      if (kept instanceof Refusal) continue
      await agents.decide(
        conversation.owner,
        conversation.id,
        callId,
        decision,
        saw === null ? {} : { saw },
      )
    }
  }

  // -------------------------------------------------------------------------------------------
  // What an agent is given

  /** Whether the agent that calls is the conversation that makes a new one (ADR 0074). */
  const ofNewcomer = async (principal: Principal): Promise<boolean | Refusal> => {
    if (principal.kind !== 'agent') return false
    const found = await agents.find(principal.agentId)
    return found.ok ? found.value !== null && isNewcomer(found.value) : unavailable()
  }

  /** Why the call of that conversation holds what its sheet does not show; `null` for any other. */
  const notShown = async ({ principal, person }: ServiceCall, input: Input) => {
    const newcomer = await ofNewcomer(principal)
    if (newcomer instanceof Refusal) return newcomer
    if (!newcomer) return null
    const theirs = await offered(person)
    if (theirs instanceof Refusal) return theirs
    const why = unshown(input, theirs.connectors)
    return why === null ? null : invalid(why)
  }

  /** The name of each thing the person may give, by kind. */
  const offered = async (owner: string): Promise<AgentResourcesView | Refusal> => {
    const found = await options.grantable(owner)
    return found.ok ? found.value : unavailable()
  }

  /**
   * What this person may give this agent: what its owner may use and, when they only manage it for
   * its owner, what they may use themself (ADR 0082). Nobody reaches through a shared agent a
   * thing that is not shared with them, and only its owner gives it a skill someone else wrote.
   */
  const givable = async (agent: Conversation, person: string) => {
    const theirs = await offered(agent.owner)
    if (theirs instanceof Refusal || person === agent.owner) return theirs
    const own = await offered(person)
    if (own instanceof Refusal) return own
    const both = (field: keyof AgentResourcesView) =>
      theirs[field].filter(({ id }) => own[field].some((it) => it.id === id))
    return {
      connectors: both('connectors'),
      machines: both('machines'),
      skills: theirs.skills.filter(
        (it) => it.shared === undefined && own.skills.some(({ id }) => id === it.id),
      ),
      models: both('models'),
    }
  }

  /**
   * Why the caller may not give the agent all of these; `null` when they may. What it has stays, and
   * the rest is what may be given now. An id of anything else would say nothing to the person, and
   * give the thing once it is shared with them.
   */
  const beyond = async (agent: Conversation, person: string, wanted: Partial<Grants>) => {
    const items = await givable(agent, person)
    if (items instanceof Refusal) return items
    const all = await offered(agent.owner)
    if (all instanceof Refusal) return all
    const wider = GRANTED_KINDS.some((kind) => {
      const { field } = KINDS[kind]
      const ids = wanted[kind]
      if (ids === undefined) return false
      if (ids === null) return person !== agent.owner && agent.grants[kind] !== null
      return ids.some(
        (id) => !has(agent, kind, id, itemOf(all[field], id)) && !itemOf(items[field], id),
      )
    })
    return wider ? invalid(NOT_THEIRS) : null
  }

  /**
   * What the owner gives, without what they may not use any more: one thing gone meanwhile, such as
   * on a page left open, does not stop the others.
   */
  const stillGivable = async (agent: Conversation, wanted: Partial<Grants>) => {
    const all = await offered(agent.owner)
    if (all instanceof Refusal) return all
    return Object.fromEntries(
      GRANTED_KINDS.flatMap((kind) => {
        const ids = wanted[kind]
        if (ids === undefined) return []
        const items: readonly GrantableSkillView[] = all[KINDS[kind].field]
        const there = (id: string) => {
          const item = items.find((it) => it.id === id)
          return item !== undefined || has(agent, kind, id, item)
        }
        return [[kind, ids?.filter(there) ?? null]]
      }),
    ) as Partial<Grants>
  }

  /**
   * Whether the list newly names a skill someone else wrote. A list has no place for the version of
   * its text, so it gives none that the agent lacks.
   */
  const namesUnseen = async (agent: Conversation, skills: readonly string[] | null | undefined) => {
    if (!skills?.length) return false
    const all = await offered(agent.owner)
    return all instanceof Refusal
      ? all
      : all.skills.some(
          (it) => it.shared && skills.includes(it.id) && !has(agent, 'skill', it.id, it),
        )
  }

  const makerOf = makerWith(denyOwn)

  /** Makes an agent with `make`, and says what it asked for and did not get from its maker. */
  const making = async (
    { principal, person }: ServiceCall,
    input: Input,
    make: (agent: NewAgent, maker?: Maker) => Promise<Result<Conversation, AgentFailure>>,
  ) => {
    const asked = readNewAgent(input)
    if (asked === null) return invalid()
    const maker = await makerOf(principal)
    if (maker instanceof Refusal) return maker
    // Read before anything is made, so that what is said of it is true.
    const theirs = asked.skills?.length ? await offered(person) : null
    if (theirs instanceof Refusal) return theirs
    const made = await make(asked, maker)
    if (!made.ok) return agentRefusal(made.failure)
    const agent = made.value
    const withheld = Object.fromEntries(
      GRANTED_KINDS.flatMap((kind) => {
        const { field } = KINDS[kind]
        const missing = (asked[field] ?? []).filter((id) => !grantsGive(agent.grants, kind, id))
        return missing.length > 0 ? [[field, missing]] : []
      }),
    )
    const ofOthers = new Set(
      theirs?.skills.filter(({ shared }) => shared !== undefined).map(({ id }) => id),
    )
    const missing = Object.values(withheld).flat()
    const note = [
      ...(missing.some((id) => !ofOthers.has(id)) ? [NOT_HAD] : []),
      ...(missing.some((id) => ofOthers.has(id)) ? [WRITTEN_BY_ANOTHER] : []),
    ].join(' ')
    return { ...agentView(agent), ...(note === '' ? {} : { withheld, note }) }
  }

  /** The agent and the resource a change of one grant names, or the refusal. */
  const oneGrant = async ({ principal, person }: ServiceCall, input: Input) => {
    const agent = await reachAgent(principal, input.agent, 'agent.manage')
    if (agent instanceof Refusal) return agent
    const { kind } = input
    const id = idOf(input.resource)
    if (!isKind(kind) || id === '') return invalid()
    const givables = await givable(agent, person)
    if (givables instanceof Refusal) return givables
    // A list that names everything is made from all its owner may use, whoever changes it.
    const all = await offered(agent.owner)
    if (all instanceof Refusal) return all
    const items: readonly GrantableSkillView[] = all[KINDS[kind].field]
    const item = items.find((it) => it.id === id)
    const held = has(agent, kind, id, item)
    const newer = await options.newTexts([agent.id])
    if (!newer.ok) return unavailable()
    /** Whether it reads the text as it is now, or a text that never waits. */
    const upToDate = held && newer.value.get(agent.id)?.includes(id) !== true
    if (!held && !givables[KINDS[kind].field].some((it) => it.id === id)) return invalid(NOT_THEIRS)
    const kept = await options.accepted(agent.id)
    if (!kept.ok) return unavailable()
    /** What the person reads of the change: the agent and the thing, as `among` names it. */
    const said = (say: Say, among: readonly GrantableView[] = items) => ({
      agent: quoted(agent.title),
      thing: say('agreements', kind),
      name: nameOf(among, id),
    })
    /** The things under the names the agent knows them by. */
    const known = kind === 'skill' ? knownAs(items, kept.value) : items
    return { agent, kind, id, item, items, known, held, upToDate, said }
  }
  type OneGrant = Exclude<Awaited<ReturnType<typeof oneGrant>>, Refusal>

  /**
   * What giving the thing accepts: the text of `version`, when someone else wrote it. It is refused
   * once the skill has another, since the person would accept what they were not shown, and to anyone
   * but the agent's owner.
   */
  const accepting = (
    { agent, item, upToDate }: OneGrant,
    { person }: ServiceCall,
    { version }: Input,
  ): ReadonlyMap<string, SkillText> | Refusal | undefined => {
    if (item?.shared === undefined)
      return version === undefined ? undefined : invalid('This has no version.')
    if (version === undefined && upToDate) return undefined
    if (person !== agent.owner) return new Refusal('Forbidden', OWNER_ACCEPTS)
    if (version === undefined) return invalid(WHICH_TEXT)
    const { id, name, shared } = item
    if (version !== shared.version) return new Refusal('Changed', OTHER_TEXT)
    const { description, body } = shared
    return upToDate ? undefined : new Map([[id, { name, description, body }]])
  }

  /** The grants of the agent once the one thing is given, or taken away. */
  const regranted = (one: OneGrant, give: boolean): Partial<Grants> => {
    const { agent, kind, id, item, items, held } = one
    if (give === held) return {}
    const { shared = [] } = agent.grants
    // A skill someone else wrote stands beside every other one, which it leaves as they are.
    if (agent.grants[kind] === null && (give || (kind === 'skill' && shared.includes(id))))
      return item?.shared !== undefined || !give
        ? { shared: give ? [...shared, id] : shared.filter((it) => it !== id) }
        : {}
    // Everything the person may use becomes a list once one of them is taken away.
    const ids =
      agent.grants[kind] ?? items.filter((it) => has(agent, kind, it.id, it)).map((it) => it.id)
    const kept = ids.filter((it) => it !== id)
    return { [kind]: give ? [...kept, id] : kept }
  }

  const GRANT = {
    agent: AGENT,
    kind: oneOf(GRANTED_KINDS, 'What it is; a connector is an outside service such as Notion.'),
    resource: text('Its id, from list_what_to_give.'),
  }

  return [
    {
      name: 'list_agents',
      kind: 'read',
      right: 'conversation.see',
      description:
        'List the agents of the person, with what each one uses and whether it is stopped.',
      input: NOTHING,
      async run({ person }) {
        const found = await agents.list(person)
        if (!found.ok) return agentRefusal(found.failure)
        const [yolo, newer] = await Promise.all([
          options.yolo(person, found.value),
          options.newTexts(found.value.map(({ id }) => id)),
        ])
        if (!yolo.ok || !newer.ok) return unavailable()
        return {
          agents: found.value.map((agent): ListedAgentView =>
            inList({
              ...withNewTexts(agentView(agent), newer.value),
              yolo: yolo.value.has(agent.id),
            }),
          ),
        }
      },
    },
    {
      name: 'read_agent',
      kind: 'read',
      right: onAgent('conversation.see'),
      description: 'Read one agent: its name, its model, what it uses and whether it is stopped.',
      input: object({ agent: AGENT }),
      run: withAgent('conversation.see', async (agent, { person }) => {
        // Only its owner accepts a new text, so nobody else is told that one waits.
        if (person !== agent.owner) return agentView(agent)
        const newer = await options.newTexts([agent.id])
        return newer.ok ? withNewTexts(agentView(agent), newer.value) : unavailable()
      }),
    },
    {
      name: 'create_agent',
      kind: 'change',
      right: async (call, input) =>
        (await denyOwn(call.principal, 'agent.create')) ?? (await notShown(call, input)),
      // The default rules let an agent make another one (ADR 0057).
      own: async ({ principal }) => principal.kind === 'agent',
      // The conversation that makes a new agent makes nothing before the person accepts (ADR 0074).
      // One that cannot be read asks: nobody is made unasked.
      asks: async ({ principal }) => (await ofNewcomer(principal)) !== false,
      amends: {
        fields: ['name', 'connectors', 'folder'],
        takes: (input) => readNewAgent(input) !== null,
      },
      description:
        'Create an agent of the person, with its own conversation and notes. Give it in `context` what it is for and what it should know, and only that: it reads it once as it is born, and keeps what it needs of it in its notes. An agent you create gets at most what you have, and spends from your budget; propose the rest.',
      input: object(
        {
          ...NEW_AGENT,
          context: text(
            'What it is for and what it should know, in a few paragraphs: it keeps what it needs of it in its notes.',
          ),
          folder: text(
            "The folder of the person's list it goes in, by its name: the same name puts several agents together. Empty for none.",
          ),
          agreed: flag(
            'Only where a new agent speaks for itself before it exists: true when the last message of the person accepts it as its sheet shows it. Left out, the sheet shows and nothing is made.',
          ),
        },
        ['name'],
      ),
      async run(call, input) {
        const { agreed } = (call.state ?? {}) as { readonly agreed?: Agreement }
        // It is made for whom the person saw as they agreed, or not at all.
        const wanted = agreed ? { ...input, organizationId: agreed.organizationId } : input
        const made = await making(call, wanted, (agent, maker) =>
          agents.create(call.person, agent, maker),
        )
        return agreed && made instanceof Refusal && made.error === 'Forbidden'
          ? new Refusal(
              'Changed',
              'Who you will work for changed as they accepted, so nothing was made. Make the same call again without agreed: they read the sheet as it is now.',
            )
          : made
      },
    },
    {
      name: 'give_conversation_agent',
      kind: 'change',
      right: async (call, input) =>
        (await on('conversation.manage')(call, input)) ?? denyOwn(call.principal, 'agent.create'),
      description: 'Give a conversation without agent an agent of its own, which goes on from it.',
      input: object({ conversation: CONVERSATION, ...NEW_AGENT }, ['conversation', 'name']),
      run: withConversation('conversation.manage', (conversation, call, input) =>
        making(call, input, (asked, maker) =>
          agents.giveAgent(conversation.owner, conversation.id, asked, maker),
        ),
      ),
    },
    {
      name: 'change_agent',
      kind: 'change',
      right: onAgent('conversation.manage'),
      // An agent changes its own model only as any other change: its person decides.
      own: async (call, input) =>
        input.stopped === undefined &&
        input.model === undefined &&
        (await itself('agent')(call, input)),
      description:
        'Rename an agent, stop it, start it again, or set the model and thinking level it uses from now on.',
      input: object({
        agent: AGENT,
        name: text('Its new name.'),
        stopped: flag('true to stop it, false to start it again.'),
        model: MODEL,
        reasoning: oneOf(
          [...REASONING_LEVELS, 'default'],
          'How much the model thinks; default leaves it to the provider. Only with model.',
        ),
      }),
      run: withAgent('conversation.manage', async (agent, _call, input) => {
        const patch = readPatch(input)
        if (patch === null) return invalid()
        const { name: title, stopped, model, reasoning } = patch
        if (model !== undefined) {
          const refused = await unreachable(agent, model)
          if (refused) return refused
          const set = await agents.setModel(
            agent.owner,
            agent.id,
            model,
            reasoning === undefined || reasoning === 'default' ? null : reasoning,
          )
          if (!set.ok) return agentRefusal(set.failure)
        }
        return change(agent, { title, stopped }, agentView)
      }),
    },
    {
      name: 'change_conversation',
      kind: 'change',
      right: on('conversation.manage'),
      own: async (call, input) =>
        input.stopped === undefined && (await itself('conversation')(call, input)),
      description: 'Rename a conversation, stop it, or start it again.',
      input: object({
        conversation: CONVERSATION,
        title: text('Its new title.'),
        stopped: flag('true to stop it, false to start it again.'),
      }),
      run: withConversation('conversation.manage', async (conversation, _call, input) => {
        const patch = readConversationPatch(input)
        return patch === null ? invalid() : change(conversation, patch, conversationView)
      }),
    },
    {
      name: 'list_what_to_give',
      kind: 'read',
      right: 'agent.manage',
      description:
        'List what the person may give an agent: services (Connectors), machines, skills and accesses to models. A skill with `shared` was written by someone else, and no agent uses it before the person gives it by name: propose give_to_agent with its `version`, also when it has a new text the person has not accepted yet.',
      input: NOTHING,
      async run({ principal, person }) {
        const all = await offered(person)
        if (all instanceof Refusal || principal.kind !== 'agent') return all
        // An agent reads who wrote a skill, and none of its words before it is given (ADR 0082).
        const skills = all.skills.map(({ shared, ...skill }) => {
          if (shared === undefined) return skill
          const { version, by } = shared
          const { name, username } = by
          return {
            ...skill,
            shared: { by: { name: nameOnly(name) || 'Someone', username }, version },
          }
        })
        return { ...all, skills }
      },
    },
    {
      name: 'set_agent_grants',
      kind: 'permission',
      right: onAgent('agent.manage'),
      description:
        'Replace the whole lists of what an agent may use. To change one thing, use give_to_agent or take_from_agent.',
      input: object({ agent: AGENT, ...GRANTS }),
      async says({ principal, person }, input) {
        const agent = await reachAgent(principal, input.agent, 'agent.manage')
        if (agent instanceof Refusal) return agent
        const lists = readGrants(input)
        if (lists === null) return invalid()
        const refused = await beyond(agent, person, grantsIn(lists))
        if (refused) return refused
        const resources = await offered(agent.owner)
        if (resources instanceof Refusal) return resources
        const kept = await options.accepted(agent.id)
        if (!kept.ok) return unavailable()
        const each = GRANTED_KINDS.flatMap((kind) => {
          const { field } = KINDS[kind]
          const among = kind === 'skill' ? knownAs(resources.skills, kept.value) : resources[field]
          const ids = lists[field]
          if (ids === undefined) return []
          const names = ids?.map((id) => nameOf(among, id))
          const every = kind === 'skill' ? 'everySkill' : 'everyOne'
          return [
            (say: Say) =>
              say('agreements', field, {
                names:
                  names === undefined
                    ? say('agreements', every)
                    : names.length === 0
                      ? say('agreements', 'none')
                      : names.join(', '),
              }),
          ]
        })
        if (each.length === 0) return invalid('Say what the agent may use.')
        const unseen = await namesUnseen(agent, lists.skills)
        if (unseen instanceof Refusal) return unseen
        if (unseen) return invalid(WHICH_TEXT)
        return (say) =>
          say('agreements', 'grants', {
            agent: quoted(agent.title),
            each: each.map((it) => it(say)).join(say('agreements', 'separator')),
          })
      },
      run: withAgent('agent.manage', async (agent, { person, proposedBy }, input) => {
        const lists = readGrants(input)
        if (lists === null) return invalid()
        // The agent had it when this was proposed, and it left since.
        const unseen = proposedBy ? await namesUnseen(agent, lists.skills) : false
        if (unseen instanceof Refusal) return unseen
        if (unseen) return new Refusal('ProposalEnded', WHICH_TEXT)
        const wanted = grantsIn(lists)
        const grants = person === agent.owner ? await stillGivable(agent, wanted) : wanted
        if (grants instanceof Refusal) return grants
        const refused = await beyond(agent, person, grants)
        if (refused) return refused
        return given(agents.setGrants(agent.owner, agent.id, grants), agentView)
      }),
    },
    {
      name: 'give_to_agent',
      kind: 'permission',
      right: onAgent('agent.manage'),
      description:
        'Let an agent use one more service, machine, skill or access to models. The others it has stay.',
      input: object(
        {
          ...GRANT,
          version: text(
            'For a skill someone else wrote: the version list_what_to_give shows. Left out for anything else.',
          ),
        },
        ['kind', 'resource'],
      ),
      async says(call, input) {
        const one = await oneGrant(call, input)
        if (one instanceof Refusal) return one
        const accepts = accepting(one, call, input)
        if (accepts instanceof Refusal) return accepts
        const written = one.upToDate ? undefined : one.item
        return (say) =>
          say('agreements', 'giveToAgent', one.said(say)) + writtenBy(one.agent, written, say)
      },
      async run(call, input) {
        const one = await oneGrant(call, input)
        if (one instanceof Refusal) return one
        const accepts = accepting(one, call, input)
        // A page reads the new text and answers again, but what was proposed names one version, or none.
        if (accepts instanceof Refusal)
          return call.proposedBy && [OTHER_TEXT, WHICH_TEXT].includes(accepts.reason ?? '')
            ? new Refusal('ProposalEnded', accepts.reason)
            : accepts
        return given(
          agents.setGrants(one.agent.owner, one.agent.id, regranted(one, true), accepts),
          agentView,
        )
      },
    },
    {
      name: 'take_from_agent',
      kind: 'permission',
      right: onAgent('agent.manage'),
      description: 'Stop an agent from using one service, machine, skill or access to models.',
      input: object(GRANT, ['kind', 'resource']),
      async says(call, input) {
        const one = await oneGrant(call, input)
        if (one instanceof Refusal) return one
        if (!one.held) return invalid('This agent does not have it.')
        return (say) => say('agreements', 'takeFromAgent', one.said(say, one.known))
      },
      async run(call, input) {
        const one = await oneGrant(call, input)
        if (one instanceof Refusal) return one
        return given(
          agents.setGrants(one.agent.owner, one.agent.id, regranted(one, false)),
          agentView,
        )
      },
    },

    // -----------------------------------------------------------------------------------------
    // Conversations
    {
      name: 'open_setup_conversation',
      kind: 'change',
      right: 'conversation.start',
      description:
        "Open the conversation in which Wica's house crab sets Wica up with the person, making it the first time, and say whether a model talks there yet: the person's own, or else one an organization of theirs pays for, which the conversation then works for.",
      input: object({
        organizationId: text(
          'The organization the person is in, asked first when they have no model of their own.',
        ),
      }),
      async run({ person, request }, input) {
        const guest = await refusedToGuests(person)
        if (guest !== null) return guest
        const viewer = await options.orgs.viewer(person)
        if (!viewer.ok) return new Refusal('StorageUnavailable')
        const theirs = [...viewer.value.organizations.keys()]
        const { organizationId: first } = input
        const organizationIds = theirs.toSorted((a, b) => Number(b === first) - Number(a === first))
        return given(
          agents.openHouse(
            person,
            organizationIds,
            languageAsked(request?.headers.get('accept-language')),
          ),
          ({ conversation, talks }) => ({
            conversation: conversationView(conversation),
            talks,
          }),
        )
      },
    },
    {
      name: 'open_new_agent_conversation',
      kind: 'change',
      right: 'agent.create',
      description:
        'Open the conversation in which the person makes a new agent by talking with it, the one they left unfinished or another, and say whether a model talks there yet. It makes the agent only once the person accepts.',
      input: object({
        organizationId: text(
          'The organization the agent will work for; the person when left out. It moves an unfinished conversation only when the person said nothing there yet.',
        ),
        chosen: flag('true when the person chose who it works for: the conversation then moves.'),
        language: text('The language of the first question, such as fr; English when left out.'),
        of: text(
          'The conversation already open: once it made its agent, the answer names that agent in made, and no other conversation begins.',
        ),
      }),
      async run({ person }, input) {
        const { organizationId, chosen, language, of } = input
        const opened = agents.openNewcomer(person, {
          organizationId: typeof organizationId === 'string' ? organizationId : null,
          chosen: chosen === true,
          language,
          ...(typeof of === 'string' ? { of } : {}),
        })
        const done = await opened
        if (!done.ok) return agentRefusal(done.failure)
        const { conversation, talks, made, returned } = done.value
        const left = returned === undefined ? null : await options.orgs.organization(returned)
        return {
          conversation: conversationView(conversation),
          talks,
          ...(made === undefined ? {} : { made }),
          ...(returned === undefined
            ? {}
            : {
                returned: {
                  organizationId: returned,
                  name: left?.ok ? (left.value?.name ?? null) : null,
                },
              }),
        }
      },
    },
    {
      name: 'start_conversation',
      kind: 'change',
      modelAnswers: true,
      inEditor: true,
      right: 'conversation.start',
      description:
        'Start a conversation without agent, such as a quick question, with its first message when you give one.',
      input: object({
        title: text('Its title; taken from its first message when left out.'),
        organizationId: text('The organization it spends for; the person when left out.'),
        ...MESSAGE,
      }),
      async run(call, input) {
        const started = readNewConversation(input)
        if (started === null) return invalid()
        const message =
          input.text === undefined && input.parts === undefined ? undefined : messageIn(input)
        if (message === null) return invalid()
        const maker = await makerOf(call.principal)
        if (maker instanceof Refusal) return maker
        const made = await agents.startConversation(
          call.person,
          started.title,
          started.organizationId,
          maker,
        )
        if (!made.ok) return agentRefusal(made.failure)
        if (message === undefined) return conversationView(made.value)
        const sent = await send(call, made.value, message, { makes: true })
        return sent instanceof Refusal ? sent : { ...conversationView(made.value), ...sent }
      },
    },
    {
      name: 'find_conversations',
      kind: 'read',
      right: 'conversation.see',
      description:
        'Find conversations whose title holds every word of the query: those of the person without agent and, for an agent, the channels it is in.',
      input: object({ query: text('The words; every conversation when left out.') }),
      run: ({ person, principal }, input) =>
        given(
          agents.searchConversations(
            person,
            idOf(input.query),
            principal.kind === 'agent' ? principal.agentId : undefined,
          ),
          (found) => inList({ conversations: found.map(conversationView) }),
        ),
    },
    {
      name: 'read_conversation_details',
      kind: 'read',
      right: on('conversation.see'),
      description: 'Read what a conversation is: its title, its model, whether it is stopped.',
      input: object({ conversation: CONVERSATION }),
      run: withConversation('conversation.see', async (it, { principal }) => {
        const chooses = await choosesModel(principal, it)
        if (chooses === null) return unavailable()
        if (chooses) return conversationView(it)
        // Each agent of a channel answers with its own model.
        const isChannel = it.place?.kind === 'channel'
        return { ...conversationView(it), answersWith: isChannel ? null : await answeringModel(it) }
      }),
    },
    {
      name: 'read_channel_now',
      kind: 'read',
      right: on('conversation.see'),
      description:
        'Read which agents of a channel work there now, and which wait for an answer of the person they belong to. `cardHeld`: the one asked for the card of a Wiconseil cannot be reached, so the card is asked for again only an hour after that request.',
      input: object({ conversation: CONVERSATION }, ['conversation']),
      run: withConversation('conversation.see', async (conversation) => {
        if (conversation.agent !== 'channel')
          return new Refusal('InvalidRequest', 'This conversation is no channel.')
        const working = await agents.workingIn(conversation)
        if (!working.ok) return unavailable()
        const waiting = await agents.waitingIn(conversation)
        return {
          working: working.value.filter((id) => !waiting.includes(id)),
          waiting,
          ...((await agents.cardHeldIn(conversation)) ? { cardHeld: true } : {}),
        } satisfies ChannelNowView
      }),
    },
    {
      name: 'read_messages',
      kind: 'read',
      right: on('conversation.see'),
      description:
        'Read what was said and done in a conversation of the person, oldest first, after a position. Read again from `last` to follow it.',
      input: object({
        conversation: CONVERSATION,
        after: number('The last position already read; the start when left out.'),
        limit: number(`How many at most, up to ${READ_LIMIT}.`),
      }),
      run: withWords(async (conversation, _call, input) => {
        const after = input.after ?? 0
        const limit = input.limit ?? READ_LIMIT
        if (!Number.isSafeInteger(after) || !Number.isSafeInteger(limit))
          return invalid('"after" and "limit" must be whole numbers.')
        const entries = await entriesOf(conversation)
        if (entries === null) return unavailable()
        const page = entries
          .filter((entry) => entry.seq > (after as number))
          .slice(0, Math.min(Math.max(limit as number, 1), READ_LIMIT))
        const last = page.at(-1)?.seq ?? (after as number)
        const words = writersIn(
          entries.map((entry) => entry.item as Item),
          conversation.owner,
        )
        return {
          items: page.map((entry) => {
            const view = itemView(entry.seq, entry.item as Item)
            return 'text' in view && view.kind !== 'failure'
              ? wordsBy(view, words.get(entry.item.id) ?? [])
              : view
          }),
          last,
          more: entries.some((entry) => entry.seq > last),
        }
      }),
    },
    {
      name: 'read_answer',
      kind: 'read',
      right: on('conversation.see'),
      description:
        'Read the answer to a message sent with send_message, or whether the agent still works on it.',
      input: object({
        conversation: CONVERSATION,
        after: number('The position send_message gave.'),
      }),
      run: withConversation('conversation.see', async (conversation, { principal }, input) => {
        const after = input.after ?? 0
        if (!Number.isSafeInteger(after)) return invalid()
        if (await answersApart(principal, conversation))
          return new Refusal('Forbidden', 'An agent reads a Wiconseil only with its card.')
        const entries = await entriesOf(conversation)
        if (entries === null) return unavailable()
        const items = entries.map((entry) => entry.item as Item)
        const sent = entries.filter((entry) => entry.seq <= (after as number)).length
        const state = answerState(items, sent)
        const words = writersIn(items, conversation.owner)
        return wordsBy(
          state,
          state.status === 'completed'
            ? union(...items.slice(sent).map(({ id }) => words.get(id) ?? []))
            : [],
        )
      }),
    },
    {
      name: 'send_to_conversation',
      kind: 'change',
      // One that was taken already is answered once (ADR 0105), and counts once.
      modelAnswers: async (_call, input) => {
        if (typeof input.id !== 'string' || input.again !== true) return true
        const found = await agents.find(idOf(input.conversation))
        if (!found.ok || found.value === null) return true
        const taken = await agents.hasMessage(found.value.owner, found.value.id, input.id)
        return !taken.ok || !taken.value
      },
      inEditor: true,
      right: on('conversation.talk'),
      own: madeByCaller('conversation'),
      description:
        'Send a message to an agent of the person, or in one of their conversations. Read the answer later with read_answer.',
      input: object(
        {
          conversation: CONVERSATION,
          ...MESSAGE,
          answers: {
            type: 'object',
            description:
              'The request the message answers, with what its sheet showed, in the page of Wica only.',
          },
          step: text('The step of the sheet the message answers, in the page of Wica only.'),
          as: text('Who wrote the message, in the page of Wica only.'),
          again: {
            type: 'boolean',
            description:
              'Whether the message was sent before without an answer, in the page of Wica only.',
          },
          seen: {
            type: 'array',
            items: { type: 'string' },
            description:
              'The last items its writer had read as they wrote it, in the page of Wica only.',
          },
        },
        ['conversation'],
      ),
      run: withConversation('conversation.talk', async (conversation, call, input) => {
        const message = messageIn(input)
        return message === null ? invalid('Give the message.') : send(call, conversation, message)
      }),
    },
    {
      name: 'rewrite_conversation',
      kind: 'change',
      modelAnswers: true,
      personal: true,
      right: on('conversation.talk'),
      description:
        'Change an earlier message of the person, or have the reply to one made again: everything after it is dropped and the conversation goes on from there.',
      input: object(
        {
          conversation: CONVERSATION,
          itemId: text('The message, by its id in read_messages.'),
          ...MESSAGE,
        },
        ['itemId'],
      ),
      run: withConversation('conversation.talk', async (conversation, call, input) => {
        const { text: said, ...rest } = input
        const edit = readEdit(
          typeof said === 'string' ? { ...rest, parts: [{ type: 'text', text: said }] } : rest,
        )
        if (edit === null) return invalid()
        const refused = await refusedChoice(call, conversation, edit)
        if (refused) return refused
        const { itemId, parts, reasoning, id, model } = edit
        const sender = await senderOf(call, conversation)
        if (sender instanceof Refusal) return sender
        const { person: personId, principal } = call
        const manages = await reach(principal, conversation.id, 'conversation.manage')
        if (manages instanceof Refusal && manages.error === 'StorageUnavailable') return manages
        return given(
          agents.rewrite(conversation.owner, conversation.id, {
            itemId,
            ...(parts === undefined ? {} : { parts }),
            ...(reasoning === undefined ? {} : { reasoning }),
            ...(model === undefined ? {} : { model }),
            ...(id === undefined ? {} : { actionId: id }),
            ...(personId === conversation.owner
              ? {}
              : { by: { personId, manages: !(manages instanceof Refusal) } }),
            ...sender,
          }),
          conversationView,
        )
      }),
    },
    {
      name: 'show_branch',
      kind: 'change',
      right: on('conversation.talk'),
      description:
        'Show another version of a conversation from one of its messages on, a branch an earlier change of a message left: the agent then goes on from it.',
      input: object(
        {
          conversation: CONVERSATION,
          journal: text('The branch, as the conversation lists it in its branches.'),
        },
        ['journal'],
      ),
      run: withConversation('conversation.talk', async (conversation, _call, input) => {
        const named = typeof input.journal === 'string' ? journalOf(input.journal) : null
        if (named === null || named.conversationId !== conversation.id) return invalid()
        return given(
          agents.chooseBranch(conversation.owner, conversation.id, named.rewrites),
          conversationView,
        )
      }),
    },
    {
      name: 'interrupt_conversation',
      kind: 'change',
      inEditor: true,
      right: on('conversation.talk'),
      own: madeByCaller('conversation'),
      description: 'Stop the reply an agent or a conversation is writing.',
      input: object({ conversation: CONVERSATION }, ['conversation']),
      run: withConversation('conversation.talk', (it, { principal }) =>
        given(agents.interrupt(it.owner, it.id, stopperOf(principal))),
      ),
    },
    {
      name: 'resume_conversation',
      kind: 'change',
      modelAnswers: (_call, input) => agents.goesOn(idOf(input.conversation)),
      inEditor: true,
      right: on('conversation.talk'),
      own: madeByCaller('conversation'),
      description: 'Go on with a reply that stopped half way, such as after a model failed.',
      input: object({ conversation: CONVERSATION }, ['conversation']),
      run: withConversation('conversation.talk', (it) => given(agents.resume(it.owner, it.id))),
    },
    {
      name: 'write_to_agent',
      kind: 'change',
      async right({ principal }, input) {
        const found = await reachWritten(principal, input.agent, 'conversation.talk')
        return found instanceof Refusal ? found : null
      },
      // Agents write to one another under the default rules; a rule on tool calls can restrict it.
      own: async ({ principal }) => principal.kind === 'agent',
      description:
        'Write to another agent of the person, or to one that someone else lets them talk to. You two talk in a conversation of your own, which the person can read; its answer comes back to you as a message. What you write gives it no permission of yours.',
      input: object(
        {
          agent: text('The id of the agent to write to, from list_agents or list_shared_with_me.'),
          text: text('The message.'),
        },
        ['agent', 'text'],
      ),
      async run({ principal, trust }, input) {
        const agent = await reachWritten(principal, input.agent, 'conversation.talk')
        if (agent instanceof Refusal) return agent
        if (principal.kind !== 'agent')
          return new Refusal(
            'Forbidden',
            'Only an agent writes to another one: write in its conversation.',
          )
        if (typeof input.text !== 'string' || input.text.trim() === '')
          return invalid('Give the message.')
        return given(
          agents.writeToAgent(
            principal.personId,
            principal.agentId,
            agent.id,
            [{ type: 'text', text: input.text }],
            (await trust?.()) === 'untrusted' ? 'untrusted' : 'known',
            begunIn(principal),
            readIn(principal),
          ),
          (channel) => ({ conversation: channel.id }),
        )
      },
    },
    {
      name: 'create_channel',
      kind: 'change',
      right: 'conversation.start',
      own: async ({ principal }) => principal.kind === 'agent',
      description:
        'Make a channel, a conversation of the person with several agents, where an agent answers a message that calls it with `@` and its name, and a message that calls none starts nothing. An agent that makes one is in it.',
      input: object(
        {
          name: text('Its name.'),
          agents: list(
            { type: 'string' },
            'Its agents, by id from list_agents, or from list_shared_with_me for one of someone else.',
          ),
        },
        ['name', 'agents'],
      ),
      run: async ({ principal, person }, input) => {
        const members = Array.isArray(input.agents)
          ? input.agents.filter((a) => typeof a === 'string')
          : null
        if (typeof input.name !== 'string' || input.name.trim() === '' || members === null)
          return invalid()
        const maker = await makerOf(principal)
        if (maker instanceof Refusal) return maker
        return given(
          agents.createChannel(
            person,
            {
              name: input.name,
              members,
            },
            maker,
          ),
          conversationView,
        )
      },
    },
    {
      name: 'change_channel',
      kind: 'change',
      right: on('conversation.manage'),
      // An agent adds agents to a channel it is in, or takes them out.
      own: async ({ principal }, input) =>
        principal.kind === 'agent' && (await inChannel(principal.agentId, input)),
      description: 'Rename a channel, add agents to it or take them out.',
      input: object(
        {
          conversation: text('The id of the channel.'),
          name: text('Its new name.'),
          add: list({ type: 'string' }, 'Agents to add, by id.'),
          remove: list({ type: 'string' }, 'Agents to take out, by id.'),
        },
        ['conversation'],
      ),
      run: withConversation('conversation.manage', async (channel, { principal }, input) => {
        const add = idsIn(input.add)
        const remove = idsIn(input.remove)
        return given(
          agents.changeChannel(
            channel.owner,
            channel.id,
            {
              ...(typeof input.name === 'string' ? { name: input.name } : {}),
              ...(add ? { add } : {}),
              ...(remove ? { remove } : {}),
            },
            askersFor(principal, channel.owner),
          ),
          conversationView,
        )
      }),
    },
    {
      name: 'start_wiconseil',
      kind: 'change',
      modelAnswers: true,
      right: 'conversation.start',
      // It writes to agents, as write_to_agent does.
      own: async ({ principal }) => principal.kind === 'agent',
      description:
        'Ask several agents one question and have a card say where they agree and where they disagree. Each answers alone, without the answers of the others. Use it when the person wants the opinion of several of their agents; to ask one, use write_to_agent. The person watches it in a room of its own. You are not one of those it asks. When read_conversation_details says that its card is `written`, read the card and the answers with read_messages.',
      input: object(
        {
          question: text(
            'The question, whole: they read nothing else of what the person told you, so say what they need to know to answer.',
          ),
          agents: list(
            { type: 'string' },
            'At least two agents, by id from list_agents, or from list_shared_with_me for one of someone else. The first one also writes the card.',
          ),
          action: text('Names this start, so that one sent twice counts once.'),
        },
        ['question', 'agents'],
      ),
      run: async (call, input) => {
        const { principal, person } = call
        const members = [...new Set(idsIn(input.agents) ?? [])]
        if (typeof input.question !== 'string' || input.question.trim() === '')
          return invalid('Give the question.')
        if (members.length < 2) return invalid('Choose at least two agents.')
        if (principal.kind === 'agent' && members.includes(principal.agentId))
          return invalid('Leave yourself out: give the person your own opinion here.')
        const sender = await senderOf(call, { owner: person })
        if (sender instanceof Refusal) return sender
        const parts = [{ type: 'text', text: input.question.trim() }] as const
        const action =
          typeof input.action === 'string' && input.action !== '' ? { action: input.action } : {}
        return given(
          agents.startWiconseil(person, { parts, members, ...action, ...sender }),
          conversationView,
        )
      },
    },
    {
      name: 'write_wiconseil_card',
      kind: 'change',
      modelAnswers: true,
      right: on('conversation.talk'),
      own: madeByCaller('conversation'),
      description:
        'Have the card of a Wiconseil written now, from the answers given so far. It is written by itself once all answered: use this when one of them fails, is stopped or waits too long. The card then says who is missing.',
      input: object({ conversation: text('The id of the Wiconseil.') }, ['conversation']),
      run: withConversation('conversation.talk', async (channel) =>
        given(agents.writeCard(channel.owner, channel.id), conversationView),
      ),
    },
    {
      name: 'let_agents_go_on',
      kind: 'change',
      modelAnswers: async (_call, input) => {
        const found = await agents.find(idOf(input.conversation))
        return (
          !found.ok || (found.value?.place?.kind === 'channel' && found.value.place.held !== null)
        )
      },
      // No agent answers this question for the person (ADR 0057), whatever the rules allow.
      right: async (call, input) =>
        call.principal.kind === 'agent'
          ? new Refusal('Forbidden', 'Only the person lets the agents go on.')
          : on('conversation.talk')(call, input),
      description:
        'Let the agents of a conversation answer each other again, after Wica held them at the limit of their replies. Only the person decides it.',
      input: object({ conversation: text('The id of the channel.') }, ['conversation']),
      run: withConversation('conversation.talk', async (channel) =>
        given(agents.letGoOn(channel.owner, channel.id), conversationView),
      ),
    },
    {
      name: 'mark_seen',
      // Only the person sees: no agent and no program says it for them.
      kind: 'answer',
      right: 'conversation.see',
      description: 'Keep what the person has seen of their conversations.',
      input: object(
        {
          marks: list(
            object(
              {
                journal: text('The journal, as the conversation names it.'),
                upTo: number('Every item up to this place was seen, the first one at 1.'),
                alone: list({ type: 'number' }, 'The places seen beyond it.'),
              },
              ['journal', 'upTo', 'alone'],
            ),
            'What was seen, one mark for each journal.',
          ),
        },
        ['marks'],
      ),
      run: async ({ person }, { marks }) =>
        Array.isArray(marks) && marks.length <= SEEN_MARKS_MAX && marks.every(isSeenMark)
          ? given(agents.markSeen(person, marks))
          : invalid(),
    },
    {
      name: 'arrange_conversation',
      kind: 'change',
      right: on('conversation.manage'),
      // An agent tidies those it made; hiding one also silences it, so the person decides that.
      own: async (call, input) =>
        input.hidden === undefined && (await madeByCaller('conversation')(call, input)),
      description:
        "Put an agent, a channel or a conversation in a folder of the person's list, among their favorites, or hide it. Hidden, it goes on working and sends no notification.",
      input: object(
        {
          conversation: CONVERSATION,
          folder: text('The folder, by its name; empty to take it out of its folder.'),
          favorite: flag('true to keep it at the top.'),
          hidden: flag('true to hide it.'),
        },
        ['conversation'],
      ),
      run: withConversation('conversation.manage', async (conversation, _call, input) =>
        given(
          agents.arrange(conversation.owner, conversation.id, {
            ...(typeof input.folder === 'string' ? { folder: input.folder } : {}),
            ...(typeof input.favorite === 'boolean' ? { favorite: input.favorite } : {}),
            ...(typeof input.hidden === 'boolean' ? { hidden: input.hidden } : {}),
          }),
          conversationView,
        ),
      ),
    },
    {
      name: 'put_away_agent',
      kind: 'change',
      right: onAgent('conversation.manage'),
      // The agent that made one for a task puts it away once it reported (ADR 0057).
      own: madeByCaller('agent'),
      description:
        'Put away an agent made for one task, once it reported: it is paused and hidden, and comes back when the person starts it again.',
      input: object({ agent: text('The id of the agent, from list_agents.') }, ['agent']),
      run: withAgent('conversation.manage', async (agent, { principal }) => {
        const stopped = await agents.setStopped(agent.owner, agent.id, true, stopperOf(principal))
        if (!stopped.ok) return agentRefusal(stopped.failure)
        return given(agents.arrange(agent.owner, agent.id, { hidden: true }), agentView)
      }),
    },
    {
      name: 'answer_question',
      kind: 'change',
      modelAnswers: (_call, input) => agents.goesOn(idOf(input.conversation), idOf(input.callId)),
      inEditor: true,
      right: on('conversation.talk'),
      description: 'Answer a question an agent asked the person in its conversation.',
      input: object(
        {
          conversation: CONVERSATION,
          callId: text('The question, by its callId in read_messages.'),
          answer: {
            type: 'object',
            description:
              'One of {"kind":"text","text"}, {"kind":"choice","label"}, {"kind":"multiple","labels"}, {"kind":"confirm","yes"} or {"kind":"form","values"}.',
          },
        },
        ['conversation', 'callId', 'answer'],
      ),
      run: withConversation('conversation.talk', async (it, call, input) => {
        const answer = readAnswer(input)
        if (answer === null) return invalid()
        const sender = (await elsewhere(call, it)) ?? (await senderOf(call, it))
        return sender instanceof Refusal
          ? sender
          : given(agents.answer(it.owner, it.id, answer.callId, answer.answer, sender.from))
      }),
    },
    {
      name: 'answer_tool_question',
      kind: 'change',
      modelAnswers: (_call, input) => agents.goesOn(idOf(input.conversation), idOf(input.callId)),
      inEditor: true,
      right: on('conversation.talk'),
      description:
        'Answer what an outside service asks the person while one of its tools runs, such as a form to fill.',
      input: object(
        {
          conversation: CONVERSATION,
          callId: text('The call that asks, by its callId in read_messages.'),
          answer: {
            type: 'object',
            description:
              'For each request, by its id, {"action":"accept","content":{…}}, {"action":"decline"} or {"action":"cancel"}.',
          },
        },
        ['conversation', 'callId', 'answer'],
      ),
      run: withConversation('conversation.talk', async (it, call, input) => {
        const answer = readToolAnswer(input)
        if (answer === null) return invalid()
        const sender = (await elsewhere(call, it)) ?? (await senderOf(call, it))
        return sender instanceof Refusal
          ? sender
          : given(agents.answerTool(it.owner, it.id, answer.callId, answer.answer, sender.from))
      }),
    },
    {
      name: 'decide_call',
      kind: 'answer',
      modelAnswers: (_call, input) => agents.goesOn(idOf(input.conversation), idOf(input.callId)),
      inEditor: true,
      right: on('conversation.approve'),
      description:
        'Agree to a call of an agent that waits for the permission of the person, or not.',
      input: object(
        { conversation: CONVERSATION, callId: text('The call.'), decision: { type: 'object' } },
        ['conversation', 'callId', 'decision'],
      ),
      run: withConversation('conversation.approve', async (it, call, input) => {
        const read = readDecision(input)
        if (read === null) return invalid()
        const closed = (await elsewhere(call, it)) ?? (await blind(call, it, read))
        if (closed) return closed
        const asked = await agents.stillAsked(it.owner, it.id, read.callId)
        if (!asked.ok) return agentRefusal(asked.failure)
        if (!asked.value)
          return new Refusal(
            'UnknownRequest',
            'Nobody asks for this any more, so nothing was done.',
          )
        const { answer, ...said } = read.decision
        const accepts = answer === 'allow' && isNewcomer(it)
        const shown = 'shown' in said ? said.shown : undefined
        if (accepts) {
          const current = await isCurrent(it, read.callId, shown)
          if (current instanceof Refusal) return current
          if (!current)
            return new Refusal('Changed', 'What this sheet shows has changed. Read it again.')
          // Said now, while the person looks, rather than once the crab cannot do it.
          if (shown?.organizationId) {
            const place = { kind: 'organization', id: shown.organizationId } as const
            const allowed = await may(call.principal, 'agent.create', place)
            if (allowed === null) return unavailable()
            if (!allowed) return new Refusal('NotAMember')
          }
        }
        // Wica keeps the person's answer to a call of its own tool before it wakes the agent,
        // which is never asked whether the person agreed. Another tool's call has no record here.
        const { address, request } = call
        const kept = await options.decided(
          call.principal,
          it.id,
          read.callId,
          {
            ...read.decision,
            ...(accepts && shown ? { agreed: { organizationId: shown.organizationId } } : {}),
          } as Decision,
          {
            ...(address ? { address } : {}),
            ...(request ? { request } : {}),
          },
        )
        if (kept instanceof Refusal) return kept
        const { decision } = read
        const woken = await agents.decide(
          it.owner,
          it.id,
          read.callId,
          decision.answer === 'allow' ? { answer: 'allow' } : decision,
        )
        if (!woken.ok) return agentRefusal(woken.failure)
        return kept?.secret === undefined ? null : kept
      }),
    },

    {
      name: 'read_waiting_call',
      kind: 'read',
      right: on('conversation.approve'),
      description:
        'Read what a call that waits for the permission of the person would send, so that they judge it; nothing when it no longer waits.',
      input: object({ conversation: CONVERSATION, callId: text('The call that waits.') }, [
        'conversation',
        'callId',
      ]),
      run: withConversation('conversation.approve', async (it, call, input) => {
        if (typeof input.callId !== 'string') return invalid()
        const found = await agents.waitingInput(it.owner, it.id, input.callId)
        if (!found.ok) return agentRefusal(found.failure)
        const waiting = found.value
        if (waiting === null) return { call: null }
        const sight = await options.sight(it)
        if (!sight.ok) return unavailable()
        const { tool } = waiting
        const entries = await entriesOf(it)
        if (entries === null) return unavailable()
        const items = entries.map((entry) => entry.item as Item)
        return {
          call: wordsBy(
            {
              input: waitingSeenBy(call.principal, waiting.input, true, (sent) =>
                shownInput(tool, sent, sight.value),
              ),
            },
            askedForCall(items, it.owner, input.callId) ?? [],
          ),
        }
      }),
    },

    {
      name: 'read_lasting_permission',
      kind: 'read',
      right: on('conversation.approve'),
      description:
        'Read what the person would set to yolo or to no so that calls like one waiting for their permission go on, or are refused, without asking, which they may do as they answer it; nothing for an answer of theirs that would not hold, such as yolo when this Wica or an organization asks.',
      input: object({ conversation: CONVERSATION, callId: text('The call that waits.') }, [
        'conversation',
        'callId',
      ]),
      run: withConversation('conversation.approve', async (it, call, input) => {
        if (typeof input.callId !== 'string') return invalid()
        const warned = await options.warned(call.person)
        if (!warned.ok) return unavailable()
        const found = await agents.lastingPermission(it.owner, it.id, input.callId)
        if (!found.ok) return agentRefusal(found.failure)
        const { yolo, no, askedBy } = found.value
        // Whoever manages it for its owner sets none of their answers.
        const placed = (answer: typeof yolo) =>
          answer === null || it.owner !== call.person ? null : placeOf(answer)
        return chosenBy(
          {
            allow: placed(yolo),
            refuse: placed(no),
            askedBy: await options.askerNames(askedBy),
            warned: warned.value,
          } satisfies LastingView,
          { owner: null, fields: ['askedBy'] },
        )
      }),
    },

    // -----------------------------------------------------------------------------------------
    // The trash
    {
      name: 'trash_conversation',
      kind: 'change',
      right: on('conversation.manage'),
      description:
        'Put an agent or a conversation in the trash, where Wica erases it after 30 days unless the person restores it.',
      input: object({ conversation: CONVERSATION }, ['conversation']),
      run: withConversation('conversation.manage', (it) =>
        given(agents.trash(it.owner, it.id), conversationView),
      ),
    },
    {
      name: 'list_trash',
      kind: 'read',
      right: 'conversation.see',
      description: 'List the agents and conversations in the trash of the person.',
      input: NOTHING,
      run: ({ person }) =>
        given(agents.trashed(person), (found) =>
          inList({ conversations: found.map(conversationView) }),
        ),
    },
    {
      name: 'restore_conversation',
      kind: 'change',
      right: on('conversation.manage'),
      description: 'Take an agent or a conversation out of the trash, as it was.',
      input: object(
        {
          conversation: CONVERSATION,
          name: text('A new name for the agent, when another one took its name meanwhile.'),
        },
        ['conversation'],
      ),
      run: withConversation('conversation.manage', async (it, _call, input) => {
        const restore = readRestore(input)
        return restore === null
          ? invalid()
          : given(agents.restore(it.owner, it.id, restore.name), conversationView)
      }),
    },
    {
      name: 'erase_conversation',
      kind: 'erases',
      right: on('conversation.erase'),
      description: 'Erase for good an agent or a conversation of the trash.',
      input: object({ conversation: CONVERSATION }, ['conversation']),
      run: withConversation('conversation.erase', (it) => given(agents.erase(it.owner, it.id))),
    },

    // -----------------------------------------------------------------------------------------
    // An agent's timers, memory, webhook and limits
    {
      name: 'list_agent_timers',
      kind: 'read',
      right: onAgent('conversation.see'),
      description:
        'List the timers of an agent, and its checks: the scripts that wake it when they find something, with what each last answered. The words of someone else are left out: give `timer` to read that one whole.',
      input: object({
        agent: AGENT,
        timer: text('The id of one timer or check, to read it alone and whole.'),
      }),
      run: withAgent('conversation.see', async (agent, _call, input) => {
        const checks = await agents.checks(agent.owner, agent.id)
        if (!checks.ok) return given(Promise.resolve(checks))
        // A failure repeats what a call gave back, which may hold a secret Wica hides elsewhere.
        const sight = await options.sight(agent)
        if (!sight.ok) return unavailable()
        const timers = await agents.timers(agent.owner, agent.id)
        if (!timers.ok) return agentRefusal(timers.failure)
        const isNamed = ({ id }: { readonly id: string }) =>
          input.timer === undefined || id === input.timer
        // Hidden in the check itself: what the view says of whose words these are has to stay.
        const { known } = sight.value
        const hidden = (check: Check): Check => ({
          ...check,
          ...known.value({ note: check.note, script: check.script, last: check.last }),
        })
        const shown = {
          timers: await Promise.all(timers.value.filter(isNamed).map(timerSeen)),
          checks: await Promise.all(
            checks.value
              .filter(isNamed)
              .map(async (check) => checkView(hidden(check), await askerOf(check))),
          ),
        }
        if (input.timer === undefined) return inList(shown)
        return shown.timers.length + shown.checks.length === 0
          ? invalid('This agent has no timer or check with this identifier.')
          : shown
      }),
    },
    {
      name: 'set_agent_timer',
      kind: 'change',
      right: onAgent('agent.manage'),
      own: itself('agent'),
      description:
        'Set a timer that wakes an agent with a note: at a date, after some minutes, or every so many minutes.',
      input: object(
        {
          agent: AGENT,
          note: text('What the agent reads when the timer fires.'),
          at: text('An ISO 8601 date.'),
          inMinutes: number('After this many minutes.'),
          everyMinutes: number('Every so many minutes.'),
        },
        ['note'],
      ),
      run: withAgent('agent.manage', async (agent, { principal }, input) => {
        const timer = readTimer(input)
        const setBy =
          principal.kind === 'agent' ? 'agent' : isInterface(principal) ? 'person' : 'program'
        return timer === null
          ? invalid()
          : given(
              agents.setTimer(
                agent.owner,
                agent.id,
                timer,
                setBy,
                askersFor(principal, agent.owner),
                readIn(principal),
                isRepeated(principal),
              ),
              timerSeen,
            )
      }),
    },
    {
      name: 'cancel_agent_timer',
      kind: 'change',
      right: onAgent('agent.manage'),
      own: itself('agent'),
      managersSettle: itself('agent'),
      description: 'Cancel a timer or a check of an agent.',
      input: object({ agent: AGENT, timer: text('Its id, from list_agent_timers.') }, ['timer']),
      run: withAgent('agent.manage', async (agent, _call, input) => {
        const id = idOf(input.timer)
        const timer = await agents.cancelTimer(agent.owner, agent.id, id)
        return given(
          timer.ok && !timer.value
            ? agents.cancelCheck(agent.owner, agent.id, id)
            : Promise.resolve(timer),
          (cancelled) => ({ cancelled }),
        )
      }),
    },
    {
      name: 'restore_agent_timer',
      kind: 'change',
      right: onAgent('agent.manage'),
      own: itself('agent'),
      managersSettle: itself('agent'),
      description:
        'Put back a timer or a check of an agent cancelled less than a day ago, as it was. One whose time passed meanwhile fires at once.',
      input: object({ agent: AGENT, timer: text('The id it had.') }, ['timer']),
      run: withAgent('agent.manage', async (agent, _call, input) => {
        const id = idOf(input.timer)
        const timer = await agents.restoreTimer(agent.owner, agent.id, id)
        return timer.ok || timer.failure._tag !== 'InvalidTimer'
          ? given(Promise.resolve(timer), timerMoment)
          : given(agents.restoreCheck(agent.owner, agent.id, id), (check) => ({
              id,
              nextAt: checkView(check, null).nextAt,
            }))
      }),
    },
    {
      name: 'postpone_agent_timer',
      kind: 'change',
      right: onAgent('agent.manage'),
      own: itself('agent'),
      managersSettle: itself('agent'),
      description:
        'Move the next time of a timer of an agent to another moment. Of a timer that repeats, only that time moves, no later than the one after it, and the others keep their hours. It is refused when the timer fired or was moved since you read its next time.',
      input: object(
        {
          agent: AGENT,
          timer: text('Its id, from list_agent_timers.'),
          from: text('The time to move: its nextAt, as list_agent_timers gave it.'),
          at: text('When it fires instead, an ISO 8601 date with its time zone.'),
        },
        ['timer', 'from', 'at'],
      ),
      run: withAgent('agent.manage', async (agent, _call, input) =>
        typeof input.from === 'string' && typeof input.at === 'string'
          ? given(
              agents.postponeTimer(agent.owner, agent.id, idOf(input.timer), {
                from: input.from,
                at: input.at,
              }),
              timerMoment,
            )
          : invalid(),
      ),
    },
    {
      name: 'renew_agent_webhook',
      kind: 'permission',
      // Whoever read the address keeps it, so only the owner makes one: someone who manages the
      // agent may stop doing so (ADR 0082).
      right: async (call, input) =>
        (await onAgent('conversation.erase')(call, input)) ?? refusedToGuests(call.person),
      makesSecret: true,
      description:
        'Give an agent a new address that wakes it, for an outside program to call; the old one stops working. The address is shown once, to the person alone.',
      input: object({ agent: AGENT }),
      async says({ principal }, input) {
        const agent = await reachAgent(principal, input.agent, 'conversation.erase')
        return agent instanceof Refusal
          ? agent
          : (say) => say('agreements', 'newAddress', { agent: quoted(agent.title) })
      },
      run: withAgent('conversation.erase', async (agent, { address }) => {
        const renewed = await agents.newWebhook(agent.owner, agent.id)
        if (!renewed.ok) return agentRefusal(renewed.failure)
        const token = renewed.value
        const path = webhookPath(token)
        return new WithSecret(
          { hasWebhook: true },
          { token, url: address === undefined ? path : new URL(path, address).href },
        )
      }),
    },
    {
      name: 'set_agent_budget',
      kind: 'change',
      right: onAgent('agent.manage'),
      description: 'Set or remove the monthly budget of an agent.',
      input: object(
        {
          agent: AGENT,
          cap: {
            description:
              'The budget: {"kind":"amount","amount":20} in dollars, {"kind":"share","share":0.5} of what the person may spend, or null to remove it.',
          },
        },
        ['cap'],
      ),
      run: withAgent('agent.manage', async (agent, _call, input) => {
        const read = readCap(input)
        if (read === null) return invalid()
        // A limit holds for the key of whoever sets it (ADR 0088), and this one spends another's.
        if (read.cap !== null && agent.organizationId !== null)
          return invalid(
            'An organization pays for this agent, so only those who manage the organization limit what it spends.',
          )
        if (read.cap !== null && !options.alone) {
          const payer = await options.paidBy(agent)
          if (payer === null) return unavailable()
          if (payer === 'instance')
            return invalid(
              'This Wica pays for the model this agent answers with, so only its administrators limit what it spends. A limit of yours holds once a key of yours pays.',
            )
          if (payer === 'someone')
            return invalid(
              'Someone else pays for the model this agent answers with, so a limit of yours would hold for nothing. It holds once a key of yours pays.',
            )
        }
        return given(agents.setBudget(agent.owner, agent.id, read.cap))
      }),
    },
    {
      name: 'set_agent_wake_limit',
      kind: 'change',
      right: onAgent('agent.manage'),
      description: 'Set how many times a day an agent may wake by itself.',
      input: object(
        {
          agent: AGENT,
          daily: { type: ['number', 'null'], description: 'How many; null for the usual limit.' },
        },
        ['daily'],
      ),
      run: withAgent('agent.manage', async (agent, _call, input) => {
        const read = readWakeLimit(input)
        return read === null
          ? invalid()
          : given(agents.setWakeLimit(agent.owner, agent.id, read.daily))
      }),
    },

    // -----------------------------------------------------------------------------------------
    // Notifications
    {
      name: 'read_notification_settings',
      kind: 'read',
      right: 'settings.manage',
      description: 'Read where Wica notifies the person, for what, and their quiet hours.',
      input: NOTHING,
      run: ({ person }) => given(agents.notificationSettings(person), notificationSettingsView),
    },
    {
      name: 'list_notification_channels',
      kind: 'read',
      right: 'settings.manage',
      description: 'List the ways this Wica can notify people.',
      input: NOTHING,
      run: async () => ({ channels: agents.notificationChannels() }),
    },
    {
      name: 'set_notification_settings',
      kind: 'change',
      // Whoever reads a new place reads what the agents of the person say (ADR 0084).
      async gives({ person }, input) {
        const settings = readNotificationSettings(input)
        if (settings === null) return null
        const kept = await agents.notificationSettings(person)
        if (!kept.ok) return agentRefusal(kept.failure)
        const say = sayIn(SOURCE_LANGUAGE)
        const known = new Set(kept.value.targets.map((it) => targetSaid(say, it)))
        return settings.targets.every((it) => isDevice(it) || known.has(targetSaid(say, it)))
          ? null
          : 'Whoever reads a new place reads the notifications of the person, so an agent does not add one. Propose it to them with propose_change.'
      },
      async says({ person }, input) {
        const settings = readNotificationSettings(input)
        if (settings === null) return invalid()
        const kept = await agents.notificationSettings(person)
        if (!kept.ok) return agentRefusal(kept.failure)
        const named = new Map(
          kept.value.targets.flatMap((it) =>
            isDevice(it) ? [[it.endpoint, it.name] as const] : [],
          ),
        )
        return (say) => {
          const quiet = quietSaid(say, settings.quietHours)
          const places = settings.targets.map((it) => {
            const place = isDevice(it)
              ? quoted(named.get(it.endpoint) ?? it.endpoint)
              : targetSaid(say, it)
            return `${place}, ${say('agreements', LEAST_SAID[it.minimum])}`
          })
          return places.length === 0
            ? say('agreements', 'notifyNowhere', { quiet })
            : say('agreements', 'notify', {
                places: places.join(say('agreements', 'separator')),
                quiet,
              })
        }
      },
      right: 'settings.manage',
      // The link that confirms an email address needs Wica's own address, which a request tells.
      atOnce: true,
      description:
        'Replace where Wica notifies the person and their quiet hours; start from read_notification_settings.',
      input: object(
        {
          targets: list(
            { type: 'object' },
            'Every place, each with the least urgency (`minimum`: low, normal or high) it takes: {"channel":"email","address"}, {"channel":"ntfy","server","topic"}, or a device as it was read, with its channel and endpoint. A device left out stays; only the person adds one, from that device.',
          ),
          quietHours: {
            type: ['object', 'null'],
            description:
              '{"from","to"} in minutes after midnight, "timeZone" such as Europe/Paris, and "passes": low, normal, high or nothing; null for none.',
          },
        },
        ['targets', 'quietHours'],
      ),
      async run({ person, principal, address }, input) {
        const settings = readNotificationSettings(input)
        if (settings === null) return invalid()
        // Only a request tells Wica's address: without one, the person agrees first, with theirs.
        if (address === undefined && settings.targets.some(({ channel }) => channel === 'email'))
          return new Waiting({ for: 'agreement' })
        const origin = address === undefined ? '' : new URL(address).origin
        const link = (token: string) =>
          `${origin}/api/settings/notifications/confirm?token=${encodeURIComponent(token)}`
        return given(agents.setNotificationSettings(person, settings, link, stillOf(principal)))
      },
    },
    // A browser subscribes with a key of Wica's, once its person let it: only the interface does it.
    {
      name: 'read_notification_key',
      kind: 'answer',
      right: 'settings.manage',
      description: 'Read the public key a browser subscribes to the notifications with.',
      input: NOTHING,
      run: () => given(agents.notificationKey(), (key) => ({ key })),
    },
    {
      name: 'add_notification_device',
      kind: 'answer',
      right: 'settings.manage',
      description:
        'Turn the notifications of this device on: a browser with its subscription, or a computer with the application.',
      input: object(
        {
          endpoint: text('The address of the subscription of a browser.'),
          keys: { type: 'object', description: 'The keys of its subscription: p256dh and auth.' },
          computer: text('The id of the computer, from list_machines, in place of a subscription.'),
          name: text('What the person recognizes it by, such as Firefox on Android.'),
          replaces: text('The address it had before, when it changed.'),
        },
        ['name'],
      ),
      async run({ person, principal }, input) {
        const device = readNotificationDevice(input)
        return device === null
          ? invalid()
          : given(agents.addNotificationDevice(person, device, stillOf(principal)))
      },
    },
    {
      name: 'list_waiting_notifications',
      kind: 'answer',
      right: 'settings.manage',
      description: 'List the notifications sent to the person that still wait for them.',
      input: NOTHING,
      run: ({ person }) => given(agents.waitingNotifications(person), (waiting) => ({ waiting })),
    },
    {
      name: 'turn_notification_device',
      kind: 'change',
      right: 'settings.manage',
      description:
        "Turn the notifications of one of the person's devices off, or on again; its endpoint is in read_notification_settings.",
      input: object(
        {
          endpoint: text('The device, by its endpoint.'),
          on: { type: 'boolean', description: 'Whether it receives notifications.' },
        },
        ['endpoint', 'on'],
      ),
      run: async ({ person }, input) =>
        typeof input.on === 'boolean'
          ? given(agents.turnNotificationDevice(person, idOf(input.endpoint), input.on))
          : invalid(),
    },
    {
      name: 'remove_notification_device',
      kind: 'change',
      personal: true,
      right: 'settings.manage',
      description:
        "Remove one of the person's devices from their notifications, by its endpoint in read_notification_settings; only that device can add itself back.",
      input: object({ endpoint: text('The device, by its endpoint.') }, ['endpoint']),
      run: ({ person }, input) =>
        given(agents.removeNotificationDevice(person, idOf(input.endpoint))),
    },
    {
      name: 'test_notifications',
      kind: 'change',
      right: 'settings.manage',
      description:
        'Send the person a test notification everywhere they receive them, and tell which places took it.',
      input: NOTHING,
      run: ({ person }) =>
        given(agents.testNotifications(person), (tested) => ({
          tested: tested.map(({ target, taken }) => ({
            channel: target.channel,
            place: isDevice(target)
              ? target.endpoint
              : target.channel === 'email'
                ? target.address
                : `${target.server}/${target.topic}`,
            taken,
          })),
        })),
    },
    {
      // The link sent to an address proves that the person reads it, so only opening it counts.
      name: 'confirm_notification_address',
      kind: 'answer',
      right: 'settings.manage',
      description: 'Confirm an email address for notifications, from the link sent to it.',
      input: object({ token: text('The secret of the link.') }, ['token']),
      run: ({ person }, input) =>
        given(agents.confirmTarget(person, idOf(input.token)), (confirmed) => ({ confirmed })),
    },
  ]

  /** Renames or stops a conversation, then gives it back as it is. */
  async function change(
    conversation: Conversation,
    patch: { readonly title?: string | undefined; readonly stopped?: boolean | undefined },
    view: (conversation: Conversation) => unknown,
  ) {
    const { owner, id } = conversation
    if (patch.title !== undefined) {
      const renamed = await agents.rename(owner, id, patch.title)
      if (!renamed.ok) return agentRefusal(renamed.failure)
    }
    if (patch.stopped !== undefined) {
      const changed = await agents.setStopped(owner, id, patch.stopped)
      if (!changed.ok) return agentRefusal(changed.failure)
    }
    return given(agents.get(owner, id), view)
  }
}
