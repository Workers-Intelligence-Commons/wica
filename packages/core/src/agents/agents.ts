// The agents module assembled: the service Wica's API uses, over the runner, the notifier and the
// harness of each agent.

import {
  type Item,
  JournalFailed,
  type Meta,
  type ModelPort,
  type Part,
  type PromiseJournal,
  replay,
  type ScriptMode,
} from '@workers-intelligence-commons/harness'
import { answerParts } from '@workers-intelligence-commons/question-tools'
import { plainMessage } from '@workers-intelligence-commons/wica-client/passage'
import {
  indexStream,
  journalId,
  journalOf as journalOfName,
} from '@workers-intelligence-commons/wica-client/protocol'
import type { SeenMark, SeenStore } from '../seen/port.ts'
import {
  rootOf,
  sameConversation,
  roomGivenIn,
  type Language,
  SOURCE_LANGUAGE,
  isCall,
} from '@workers-intelligence-commons/wica-client/api'
import {
  asPerson,
  type CountAnswer,
  type Authorization,
  EVERY_GRANT,
  GRANTED_KINDS,
  type Grants,
  union,
  UNKNOWN_ASKER,
} from '../authz/port.ts'
import type { Deciding } from '../permissions/port.ts'
import type { Permission, PermissionStore } from '../permissions/port.ts'
import { NOTHING_LASTS, programNamed, quoted, writersNamed } from '../services/port.ts'
import type { Quotas } from '../quotas/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { SyncLog } from '../sync/port.ts'
import {
  type AgentServices,
  type AgentSkills,
  assemble,
  lastingPermission,
  type UsedModel,
  type ToolSources,
} from './assemble.ts'
import { HOUSE_TITLE, openHouse } from './house.ts'
import type { LedDeps } from './led.ts'
import { NEWCOMER_TITLE, newcomerLanguage, openNewcomer } from './newcomer.ts'
import { readableBy } from './reach.ts'
import {
  asAsked,
  begunForCall,
  askedForPage,
  allOf,
  notedFor,
  NO_LONGER,
  waitingForOthers,
} from './asked.ts'
import { type CheckOptions, type Checks, createChecks, MOST_CHECKS } from './checks.ts'
import { checkNotice, heldNotice, stillWaits } from './notices.ts'
import { createNotifier, type Later } from './notifier.ts'
import { sayIn } from '../texts/port.ts'
import {
  type ChannelAuthor,
  type ChannelPlace,
  channelPlace,
  createChannels,
  seated,
  seatId,
  withoutMember,
} from './channels.ts'
import {
  type Elsewhere,
  isPassing,
  type Neighbour,
  type SeatOrder,
  type ChannelNamed,
} from './elsewhere.ts'
import {
  type Maker,
  TRASH_DAYS,
  conversationResource,
  currentJournal,
  DEADLINE_TIMER,
  journalsOf,
  type Conversation,
  type ConversationChange,
  type AgentFailure,
  type ChannelTarget,
  type Agents,
  type AgentStore,
  type Embeddings,
  isAside,
  isNewcomer,
  selfOf,
  titleWords,
  type NewAgent,
  type NotificationChannel,
  type NotificationSettings,
  MAX_TARGETS,
  type DeviceTarget,
  isDevice,
  type StillHolds,
  type Rewrite,
  type SendOptions,
  type Stopper,
  type Wake,
  type Wiconseil,
  type StorageUnavailable,
} from './port.ts'
import {
  GENERAL_NOTE_HEAD,
  OPENING_NOTE,
  REWRITE_META,
  type RewriteNote,
  ranNote,
  TAKEN_UP_NOTE,
  THREAD_NOTE,
} from './rewrite.ts'
import { READ_HISTORY, SEARCH_HISTORY } from './tools.ts'
import { type KnownTo, sightOver } from './shown.ts'
import { Known } from '../secrets/port.ts'
import { type Limits, handedOn, withinMaker } from './starting.ts'
import { budgetPath, createRunner, type LiveText } from './runner.ts'
import { pendingCall } from '../services/port.ts'
import { askerOfLater, firing, keptSince, plan, postponed } from './timers.ts'
import {
  backgroundOutcomeWake,
  birthWake,
  deadlineWake,
  mcpWake,
  pageWake,
  permissionDecision,
  isSent,
  mayEdit,
  messageWake,
  sentAgain,
  sourceOf,
  timerWake,
  trustOf,
  WAKE_META,
  webhookWake,
} from './wakes.ts'
import type { Files, FilesFull } from '../files/port.ts'
import type { Shelf } from '../shelf/port.ts'
import { filesIn, withCopies } from './files.ts'
import { afterBirthNote, isBirthOver } from './wicamarade.ts'

/** The identifiers of the calls `items` make. */
const callsIn = (items: readonly Item[]): string[] =>
  items.flatMap((item) => (isCall(item) ? [item.callId] : []))

/** A list of resources without repeats; `null` stays every resource of the kind. */
const unique = (list: readonly string[] | null) => (list === null ? null : [...new Set(list)])

/** The devices of the person that receive notifications, or that they turned off. */
const devicesIn = ({ targets }: NotificationSettings): readonly DeviceTarget[] =>
  targets.filter(isDevice)
const samePlace = (a: ChannelTarget, b: ChannelTarget): boolean =>
  isDevice(a)
    ? isDevice(b) && a.endpoint === b.endpoint
    : a.channel === 'email'
      ? b.channel === 'email' && a.address === b.address
      : b.channel === 'ntfy' && a.server === b.server && a.topic === b.topic
const isAmong = (place: ChannelTarget, places: readonly ChannelTarget[]) =>
  places.some((it) => samePlace(it, place))
const NO_DEVICES = fail({
  _tag: 'NotOffered',
  reason: 'This server sends no notification to this device.',
} as const)

export type AgentsDeps = {
  /**
   * Runs the scripts agents call their tools from (ADR 0104). With it, new conversations work that
   * way unless told otherwise.
   */
  readonly turnScripts?: ScriptMode
  readonly store: AgentStore
  /**
   * The journals of the conversations, on the sync streams' storage, each under its own
   * identifier (`currentJournal`): Wica gives the harness each conversation's current one.
   */
  readonly journal: PromiseJournal
  /** The model of an agent, with its person's credential and the quotas around it. */
  readonly model: (agent: Conversation) => ModelPort
  /**
   * The model and thinking level an agent uses when its person's message names none (ADR 0065),
   * from what the conversation names; absent, the conversation's own.
   */
  readonly chosenModel?: (
    agent: Pick<Conversation, 'id' | 'owner' | 'organizationId' | 'model' | 'reasoning' | 'place'>,
  ) => Promise<UsedModel>
  /** The other tools of an agent, such as the Machines MCP and the person's Connectors. */
  readonly toolSources: ToolSources
  /** The skills each agent may use; absent, agents have no skills. */
  readonly skills?: (agent: Conversation) => Promise<AgentSkills>
  /**
   * The general note of an agent (ADR 0058), which every new conversation of it starts with and
   * every compaction keeps. Absent, its pinned memory stands for it.
   */
  readonly generalNote?: (agentId: string) => Promise<string>
  /** The services of Wica as each agent's tools (ADR 0056); absent, agents reach none. */
  readonly services?: AgentServices
  /**
   * Has what the conversations left running on machines stop, for good, as they are put away (ADR
   * 0082); once it succeeded, erasing them forgets none of it. Absent, there is no machine.
   */
  readonly leavePrograms?: (
    conversationIds: readonly string[],
  ) => Promise<Result<void, { readonly _tag: string }>>
  /**
   * Forgets what is kept elsewhere about rooms that are being erased, such as the buttons that lead
   * to them (ADR 0100).
   */
  readonly forgetRooms?: (
    ids: readonly string[],
  ) => Promise<Result<void, { readonly _tag: string }>>
  /**
   * The files kept with the conversations (ADR 0072), which go where their conversation goes;
   * absent, the journals hold what calls return.
   */
  readonly files?: Pick<Files, 'of' | 'copy' | 'forget'>
  /**
   * The shelves of the conversations (ADR 0073), which go with them; absent, no conversation has
   * one.
   */
  readonly shelf?: Pick<Shelf, 'copy' | 'forget' | 'sweep' | 'pageData'>
  /**
   * The scripts that wake agents (ADR 0076), whose functions are the agents' `services` and tools;
   * absent, agents have none.
   */
  readonly checks?: CheckOptions
  /** The channels offered now. */
  readonly channels: () => readonly NotificationChannel[]
  /** How long a notification waits for the person to see what it is about (ADR 0077). */
  readonly notifyAfterMs?: number
  /** Called when a notification waits, for a platform that sets an alarm for its moment. */
  readonly scheduled?: () => void
  /** Runs work in a moment; absent, `background` waits for it. */
  readonly later?: Later
  readonly quotas: Pick<Quotas, 'takeWake' | 'setCap' | 'setWakeLimit'>
  /** Counts one answer of a model for whoever has a daily count of them, such as a guest. */
  readonly countAnswer?: CountAnswer
  /**
   * Decides whether a person may create an agent that spends for an organization, and which tools
   * each agent receives (ADR 0020).
   */
  readonly authorization: Authorization
  /** Which of these skills another person than `personId` wrote (ADR 0082). */
  readonly skillsOfOthers: (
    personId: string,
    skills: readonly string[],
  ) => Promise<Result<readonly string[], StorageUnavailable>>
  /** How a person is called, for the agents of others. */
  readonly personName: (personId: string) => Promise<string>
  /** The language a person reads, which what notifies them is written in (ADR 0098). */
  readonly languageOf: (personId: string) => Promise<Language>
  /** The username of each of the people who has one (ADR 0085). */
  readonly usernames: (ids: readonly string[]) => Promise<ReadonlyMap<string, string>>
  /** Those of these agents someone else than their owner may manage, and so rename (ADR 0082). */
  readonly managed: (agents: readonly string[]) => Promise<ReadonlySet<string>>
  /** Whether one of the two people blocked the other (ADR 0085). */
  readonly apart: (one: string, other: string) => Promise<boolean>
  /** The rooms others share with the person, whose marks are the person's own too (ADR 0075). */
  readonly sharedRooms: (
    personId: string,
  ) => Promise<Result<ReadonlySet<string>, { readonly _tag: string }>>
  /** Decides which calls go ahead without asking (ADR 0084), from what `answers` keeps. */
  readonly permissions: Deciding
  readonly answers: Pick<PermissionStore, 'at' | 'set'>
  readonly embeddings?: (agent: Conversation) => Embeddings | null
  readonly live?: LiveText
  /**
   * The values of the secrets a person may use, which the note of a rewrite hides from the calls
   * it lists (ADR 0060); absent, Wica stores no secret to hide.
   */
  readonly knownTo?: KnownTo
  readonly streamOf: (conversationId: string) => string
  /** The streams' log, from which erasing a conversation removes its stream and its history. */
  readonly log: Pick<SyncLog, 'erase' | 'trim'>
  /** What the person has seen of their conversations (ADR 0075). */
  readonly seen: SeenStore
  readonly now: () => Date
  /** A new unique identifier. */
  readonly newId: () => string
  /** A new secret that cannot be guessed, for webhook addresses. */
  readonly newToken: () => string
  /** Names this process when it claims an agent. */
  readonly holder: string
  /** The agents other places keep (ADR 0082); absent where all are together. */
  readonly elsewhere?: Elsewhere
  /**
   * Keeps work going after a request answered, such as `waitUntil` on Cloudflare. Without it, the
   * work runs on as a promise nobody awaits.
   */
  readonly background?: (work: Promise<unknown>) => void
  readonly waitMs?: number
  readonly maxSteps?: number
  /** How often, in milliseconds, a running turn looks for a stop another process stored. */
  readonly stopWatchMs?: number
}

/** SHA-256 of `text`, base64url. */
/** A journal of `base`, or the failure to read it. */
/** Why a call failed that credit put in its bank lets through (ADR 0089). */
const WAITS_FOR_CREDIT: ReadonlySet<string> = new Set(['bank_empty', 'bank_limit'])

async function readOf(
  base: PromiseJournal,
  id: string,
): Promise<Result<readonly Item[], AgentFailure>> {
  const items = await base.read(id).catch((cause: unknown) => cause)
  return Array.isArray(items)
    ? ok(items as readonly Item[])
    : fail({ _tag: 'StorageUnavailable', cause: items })
}

async function sha256(text: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  )
  return btoa(String.fromCharCode(...digest))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/** A confirmation token is `<person>.<secret>`; the person's id may hold dots itself. */
function splitToken(token: string): [string, string] {
  const dot = token.lastIndexOf('.')
  return dot < 0 ? ['', ''] : [token.slice(0, dot), token.slice(dot + 1)]
}

/** How long a confirmation link counts against the daily limit, and can be given again. */
const CONFIRMATION_WINDOW_MS = 86_400_000
/** Confirmation emails a person can have Wica send in a day. */
const DAILY_CONFIRMATIONS = 5

const DAY_MS = 86_400_000
/** How long a conversation stays in the trash before Wica erases it. */
const TRASH_MS = TRASH_DAYS * DAY_MS

/** How long timers that wait go unlooked at: a person may be allowed to talk again at any moment. */
const WAITING_AGAIN_MS = 60_000
/** Conversations one tick erases from the trash at most; the next tick goes on. */
const PURGE_BATCH = 50

/** The earlier of two dates, either of which may be absent. */
const earlier = (a: Date | null, b: Date | null) =>
  a === null ? b : b === null ? a : a.getTime() <= b.getTime() ? a : b

/** The longest title Wica takes from a first message. */
const AUTO_TITLE_MAX = 60

/** The title a first message gives: its text on one line, cut at `AUTO_TITLE_MAX`. */
function titleOf(parts: readonly Part[]): string {
  const text = parts
    .flatMap((part) => (part.type === 'text' ? [plainMessage(part.text)] : []))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > AUTO_TITLE_MAX ? `${text.slice(0, AUTO_TITLE_MAX - 1)}…` : text
}

/** The author of a message in a channel, from how it is sent. */
const authorOf = ({ from, actionId, askedBy, seen }: SendOptions = {}): ChannelAuthor =>
  from?.kind === 'agent'
    ? {
        kind: 'agent',
        agentId: from.agentId,
        trust: from.trust,
        askedBy: from.askedBy ?? [],
        readFrom: from.readFrom ?? [],
      }
    : {
        kind: 'person',
        actionId,
        seen,
        ...(askedBy?.length ? { askedBy } : {}),
        ...(from?.kind === 'someone'
          ? { someone: { personId: from.personId, name: from.name } }
          : {}),
      }

/** Why nobody writes in a Wiconseil after its question, nor changes who is in it (ADR 0107). */
const answersOnce = () =>
  fail({
    _tag: 'NotOffered',
    reason:
      'A Wiconseil asks one question to those chosen at its start: start another one, or write to one of them in its own room.',
  } as const)

/** The identifier of the agent a conversation is given: one agent per conversation. */
const givenId = async (personId: string, conversationId: string) =>
  `agent-${(await sha256(`${personId}\n${conversationId}\ngiven`)).slice(0, 32)}`

/**
 * The identifier of the Wiconseil that `action` starts, the same every time the same person, or the
 * same agent of theirs, sends it (ADR 0107).
 */
const wiconseilId = async (personId: string, by: string | null, action: string) =>
  `wiconseil-${(await sha256(`${personId}\n${by ?? ''}\n${action}\nwiconseil`)).slice(0, 32)}`

/** The identifier of the house crab's conversation of the person, the same every time. */
const houseId = async (personId: string) =>
  `house-${(await sha256(`${personId}\nhouse`)).slice(0, 32)}`

/**
 * The identifier of the conversation that makes the person's next agent (ADR 0074), the same for
 * every page that asks for it after `last`, the latest one, which is over.
 */
const newcomerId = async (personId: string, last: Conversation | null) =>
  `newcomer-${(await sha256(`${personId}\n${last === null ? '' : bornKey(last)}\nnewcomer`)).slice(0, 32)}`

/** The identifier of the one agent such a conversation makes, however often it is asked for. */
const bornId = async (conversation: Conversation) =>
  `agent-${(await sha256(`${conversation.owner}\n${bornKey(conversation)}\nborn`)).slice(0, 32)}`
/** Tells a conversation from an erased one that had the same identifier. */
const bornKey = ({ id, createdAt }: Conversation) => `${id}\n${createdAt.toISOString()}`

/** Whether `items` hold the message of the action `actionId`, as its wake-up marks it. */
const sentBy = (items: readonly Item[], actionId: string) =>
  items.some(
    (item) =>
      isSent(item) &&
      (item.meta?.[WAKE_META] as { actionId?: unknown } | undefined)?.actionId === actionId,
  )

/** Two names of agents are the same without regard to letter case or surrounding spaces. */
const nameKey = (name: string) => name.trim().toLowerCase()

/**
 * The journals of `base` as the harness of each conversation reads them: under a conversation's
 * identifier, its current journal (ADR 0033). An identifier no conversation has names a journal
 * of its own, such as that of an agent being given a conversation, written before it exists.
 */
export function currentJournals(
  base: PromiseJournal,
  store: Pick<AgentStore, 'conversation'>,
): PromiseJournal {
  const current = async (id: string) => {
    const found = await store.conversation(id)
    if (!found.ok)
      throw new JournalFailed({ message: `could not find the journal of ${id}: storage failed` })
    return found.value === null ? id : currentJournal(found.value)
  }
  return {
    read: async (id) => base.read(await current(id)),
    append: async (id, expectedLast, items) => base.append(await current(id), expectedLast, items),
    setMeta: async (id, itemId, meta) => base.setMeta(await current(id), itemId, meta),
  }
}

/**
 * The journal `journal` of `base` under the conversation `conversationId`, whose harness writes
 * there, with `meta` on the context items it writes.
 */
function journalAt(
  base: PromiseJournal,
  conversationId: string,
  journal: string,
  meta?: Meta,
): PromiseJournal {
  const at = (id: string) => (id === conversationId ? journal : id)
  const marked = (items: readonly Item[]): readonly Item[] =>
    meta === undefined
      ? items
      : items.map((item) =>
          item.kind === 'context' ? ({ ...item, meta: { ...item.meta, ...meta } } as Item) : item,
        )
  return {
    read: (id) => base.read(at(id)),
    append: (id, expectedLast, items) => base.append(at(id), expectedLast, marked(items)),
    setMeta: (id, itemId, value) => base.setMeta(at(id), itemId, value),
  }
}

/** Whether two grants give the same identifiers of each kind, in any order. */
function sameGrants(a: Grants, b: Grants): boolean {
  return GRANTED_KINDS.every((kind) => sameList(a[kind], b[kind])) && sameSkills(a, b)
}

const sameSkills = (a: Grants, b: Grants) =>
  sameList(a.skill, b.skill) && sameList(a.shared ?? [], b.shared ?? [])

function sameList(x: readonly string[] | null, y: readonly string[] | null): boolean {
  if (x === null || y === null) return x === y
  return x.length === y.length && x.every((id) => y.includes(id))
}

/** The limits of a maker, and the skills of other people it hands to nothing it makes. */
type MakerLimits = Limits & { readonly ofOthers: readonly string[] }

const whoIsKnown = (askers: readonly string[]) => askers.filter((id) => id !== UNKNOWN_ASKER)

export function createAgents(deps: AgentsDeps): Agents & {
  /** The runner, for the platform that drains queues itself, and for tests. */
  readonly drain: (agentId: string) => Promise<void>
  /** What this place does for the agents of others that other places keep. */
  readonly neighbour: Omit<Neighbour, 'answer'>
} {
  // A seat runs as its agent, with its own journals (ADR 0057).
  const store = seated(deps.store)
  /** Each conversation's current journal, under the conversation's identifier. */
  const journal = currentJournals(deps.journal, store)
  const background = deps.background ?? ((work: Promise<unknown>) => void work.catch(() => {}))
  const asksStill = stillWaits({ store, seen: deps.seen, read: (id) => deps.journal.read(id) })
  /** Nothing goes to the devices of a person who has no access to this Wica any more (ADR 0081). */
  const mayBeTold = async (personId: string) => {
    const may = await deps.authorization.may(asPerson(personId), 'conversation.see', {
      kind: 'person',
      id: personId,
    })
    return !may.ok || may.value
  }
  const notifier = createNotifier({
    store,
    channels: deps.channels,
    languageOf: deps.languageOf,
    waits: async (notification) =>
      (await mayBeTold(notification.personId)) && asksStill(notification),
    now: deps.now,
    newId: deps.newId,
    later:
      deps.later ??
      ((ms, work) => background(new Promise((done) => setTimeout(done, ms)).then(work))),
    background,
    ...(deps.scheduled ? { scheduled: deps.scheduled } : {}),
    ...(deps.notifyAfterMs === undefined ? {} : { graceMs: deps.notifyAfterMs }),
  })

  /** The general note of the agent, its pinned memory without the notes module. */
  const generalNote = async (agentId: string): Promise<string> => {
    if (deps.generalNote) return deps.generalNote(agentId).catch(() => '')
    const memory = await store.memory(agentId)
    return memory.ok ? memory.value : ''
  }
  /** A seat uses the model of its agent as the agent has it now (ADR 0057, 0065). */
  const chosenFor =
    (chosen: NonNullable<AgentsDeps['chosenModel']>) =>
    async (agent: Conversation): Promise<UsedModel> => {
      if (agent.place?.kind !== 'seat') return chosen(agent)
      const own = await store.conversation(agent.place.agent)
      if (!own.ok) return { unavailable: 'Wica could not read its storage.' }
      const { model, reasoning } = own.value ?? agent
      return chosen({ ...agent, model, reasoning })
    }
  const assembled = assemble({
    store,
    generalNote,
    journals: deps.journal,
    notifier,
    personName: deps.personName,
    ...(deps.shelf ? { keptPage: deps.shelf.pageData } : {}),
    model: deps.model,
    ...(deps.chosenModel ? { chosen: chosenFor(deps.chosenModel) } : {}),
    toolSources: deps.toolSources,
    ...(deps.skills ? { skills: deps.skills } : {}),
    ...(deps.services ? { services: deps.services } : {}),
    ...(deps.checks && deps.services ? { checks: () => checks as Checks } : {}),
    ...(deps.turnScripts ? { turnScripts: deps.turnScripts } : {}),
    permissions: deps.permissions,
    authorization: deps.authorization,
    ...(deps.embeddings ? { embeddings: deps.embeddings } : {}),
    ...(deps.waitMs === undefined ? {} : { waitMs: deps.waitMs }),
  })
  const runner = createRunner({
    store,
    journal,
    harness: assembled.harness,
    rewrite: (agent, rewrite) => rewriteJournal(agent, rewrite),
    begin: (agent) => beginConversation(agent),
    replied: (agent) => channels.replied(agent),
    dropped: (agent, wake) => channels.dropped(agent, wake),
    model: assembled.model,
    languageOf: deps.languageOf,
    notifier,
    ...(deps.scheduled ? { scheduled: deps.scheduled } : {}),
    mayWork: (agentId) => mayWake(agentId),
    mayAsk: (agentId, askers) => mayAsk(agentId, askers),
    async mayManage(agentId, people) {
      const found = await store.conversation(agentId)
      if (!found.ok) return found
      return found.value === null
        ? ok(false)
        : mayTalkTo(people, found.value, 'conversation.manage')
    },
    quotas: deps.quotas,
    async countAnswer(people) {
      for (const person of people) {
        const left = (await deps.countAnswer?.(asPerson(person), true)) ?? ok(true)
        if (!left.ok || !left.value) return left
      }
      return ok(true)
    },
    streamOf: deps.streamOf,
    now: deps.now,
    holder: deps.holder,
    ...(deps.live ? { live: deps.live } : {}),
    ...(deps.maxSteps === undefined ? {} : { maxSteps: deps.maxSteps }),
    ...(deps.stopWatchMs === undefined ? {} : { stopWatchMs: deps.stopWatchMs }),
  })

  const { services, elsewhere } = deps
  /** The scripts that wake agents; `null` when this Wica runs none. */
  const checks: Checks | null =
    deps.checks && services
      ? createChecks({
          ...deps.checks,
          store,
          keptOf: services.ofCheck,
          async callOf(agent, check, readFrom) {
            // It runs for whoever asked for the check, as the turn that set it did, and within what
            // whoever wrote what it read may reach.
            const begunBy = check.askedBy === null ? [] : [check.askedBy]
            const asked = { ...agent, askedBy: union(begunBy, readFrom), begunBy }
            return services.scripted(
              asked,
              check,
              await assembled.toolsInCheck(asked, journal, check),
            )
          },
          mayWake: (agentId) => mayWake(agentId),
          mayAsk: (agentId, askers) => mayAsk(agentId, askers),
          drain: (agentId) => background(runner.drain(agentId)),
          async notify(agent, { checkId, calls, note, services: asks }) {
            const say = sayIn(await deps.languageOf(agent.owner))
            const notice = checkNotice(agent, checkId, calls, {
              title: say('notices', 'permissionTitle', { name: agent.title }),
              text: say('notices', 'checkText', { note, services: asks }),
            })
            if (notice !== null) await notifier.notify(notice)
          },
          background,
          personName: deps.personName,
          now: deps.now,
          newId: deps.newId,
        })
      : null

  const channels = createChannels({
    store,
    journals: {
      read: (id) => deps.journal.read(id),
      append: (id, expectedLast, items) => deps.journal.append(id, expectedLast, [...items]),
    },
    now: deps.now,
    newId: deps.newId,
    instructionsOf: generalNote,
    personName: deps.personName,
    usernames: deps.usernames,
    managed: deps.managed,
    apart: deps.apart,
    async mayTalk(personId, agent) {
      const may = await mayTalkTo([personId], agent)
      return may.ok && may.value
    },
    look,
    ...(elsewhere ? { elsewhere } : {}),
    ...(deps.scheduled ? { scheduled: deps.scheduled } : {}),
    async mayAsk(seat, askers) {
      const here = await store.conversation(seat.id)
      if (!here.ok) return here
      if (here.value !== null || seat.place?.kind !== 'seat') return mayAsk(seat.id, askers)
      const agent = await look(seat.place.agent)
      if (!agent.ok) return agent
      return agent.value === null ? ok(false) : mayTalkTo(askers, agent.value)
    },
    wake: (seat, wake) => wakeAgent(seat, wake),
    nothingSeen: (seat) => nothingSeen(seat),
    async held(channel, names, message) {
      const say = sayIn(await deps.languageOf(channel.owner))
      return notifier.notify(heldNotice(channel, names, message, say))
    },
    freed: (channel) => notifier.settle(channel.owner),
  })

  /**
   * Counts nothing as seen of a conversation that has just begun, so that whatever is said there
   * before the person opens Wica is unread (ADR 0075). A failure is left alone: a conversation
   * nothing counted still shows what an agent chose to tell the person.
   */
  const nothingSeen = async ({ id, owner }: Conversation) =>
    void (await deps.seen.mark(owner, [{ journal: id, upTo: 0, alone: [] }]))

  /** The conversation `id`, also when another place keeps it (ADR 0082). */
  async function look(id: string): Promise<Result<Conversation | null, AgentFailure>> {
    const here = await store.conversation(id)
    if (!here.ok || here.value !== null) return here
    const keeper = await channels.keeperOf(id)
    if (!keeper.ok) return keeper
    return keeper.value === null ? ok(null) : keeper.value.look(id)
  }

  /** Has each seat of the channel that another place keeps do what `order` says. */
  async function orderAway(
    channelId: string,
    order: SeatOrder,
  ): Promise<Result<void, AgentFailure>> {
    if (elsewhere === undefined) return ok(undefined)
    const away = await elsewhere.seatsOf(channelId)
    if (!away.ok) return away
    for (const { id, owner } of away.value) {
      const done = await elsewhere.of(owner).order(id, order)
      if (!done.ok) return done
    }
    return ok(undefined)
  }

  /** The channels of others where the agent has a seat, which other places keep. */
  async function channelsAway(agentId: string): Promise<Result<string[], AgentFailure>> {
    if (elsewhere === undefined) return ok([])
    const seats = await store.seatsOf(agentId)
    if (!seats.ok) return seats
    const away: string[] = []
    for (const { place } of seats.value) {
      if (place?.kind !== 'seat' || place.agent !== agentId) continue
      const here = await store.conversation(place.channel)
      if (!here.ok) return here
      if (here.value === null) away.push(place.channel)
    }
    return ok(away)
  }

  /** Takes the agent out of a channel another place keeps; one that is gone holds nobody. */
  async function leaveAway(
    channelId: string,
    agentId: string,
  ): Promise<Result<void, AgentFailure>> {
    const keeper = await channels.keeperOf(channelId)
    if (!keeper.ok) return keeper
    const left = (await keeper.value?.leave(channelId, agentId)) ?? ok(undefined)
    return left.ok || isPassing(left.failure) ? left : ok(undefined)
  }

  /** The conversation, if it is the person's. */
  async function owned(
    personId: string,
    conversationId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await store.conversation(conversationId)
    if (!found.ok) return found
    if (found.value === null) return fail({ _tag: 'UnknownConversation', conversationId })
    if (found.value.owner !== personId) return fail({ _tag: 'Forbidden', conversationId })
    return ok(found.value)
  }

  /**
   * The person's conversation out of the trash (ADR 0027): one in the trash waits to be restored
   * or erased, and nothing else changes it or copies it out.
   */
  async function live(
    personId: string,
    conversationId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await owned(personId, conversationId)
    if (found.ok && found.value.deletedAt !== null) return fail({ _tag: 'InTrash', conversationId })
    return found
  }

  /** The person's conversation that has an agent. */
  async function ownAgent(
    personId: string,
    conversationId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await owned(personId, conversationId)
    if (found.ok && found.value.agent === null) return fail({ _tag: 'NotAnAgent', conversationId })
    return found
  }

  /**
   * Queues a wake-up and runs the conversation's queue in the background. What reaches a paused
   * conversation waits in its queue until it is resumed (ADR 0057).
   */
  async function wakeAgent(agent: Conversation, value: Wake): Promise<Result<void, AgentFailure>> {
    if (agent.deletedAt !== null) return fail({ _tag: 'InTrash', conversationId: agent.id })
    const queued = await store.enqueue(agent.id, value, deps.now())
    if (!queued.ok) return queued
    const owing = await channels.owing(agent, value)
    background(runner.drain(agent.id))
    return owing
  }

  /**
   * A conversation of the person, within what limits its maker when the person did not make it,
   * and spending from the agent that made it, when one did (ADR 0057).
   */
  function newConversation(
    personId: string,
    request: NewAgent,
    agent: Conversation['agent'],
    limits: MakerLimits | null,
    madeBy: string | null = null,
    maker: Pick<Conversation, 'model' | 'reasoning'> | null = null,
  ): Conversation {
    const asked: Grants =
      agent === null
        ? EVERY_GRANT
        : {
            connector: unique(request.connectors ?? []),
            machine: unique(request.machines ?? null),
            skill: unique(request.skills ?? null),
            model: unique(request.models ?? null),
          }
    const asIs: Limits = {
      grants: asked,
      organizationId: request.organizationId ?? null,
    }
    return {
      id: deps.newId(),
      owner: personId,
      ...(limits === null ? asIs : withinMaker(limits, asked, limits.ofOthers)),
      agent,
      madeBy,
      place: null,
      title: request.name,
      // Wica writes the instructions of the conversations it makes now (ADR 0035).
      instructions: '',
      // A Wicamarade that another makes takes its maker's model, unless it is asked for one
      // (ADR 0065).
      ...(request.model === undefined || request.model === null
        ? { model: maker?.model ?? null, reasoning: maker?.reasoning ?? null }
        : { model: request.model, reasoning: null }),
      toolMode: request.toolMode ?? (deps.turnScripts ? 'script' : 'fixed'),
      stopped: false,
      webhookToken: null,
      rewrites: 0,
      branch: 0,
      branches: [],
      earlier: [],
      toolsChanged: false,
      folder: null,
      favorite: false,
      hidden: false,
      sheet: null,
      look: null,
      createdAt: deps.now(),
      deletedAt: null,
    }
  }

  /**
   * Fails with `NameTaken` when another agent of the person, out of the trash, has `name` (ADR
   * 0034).
   */
  async function nameFree(
    personId: string,
    name: string,
    except: string | null,
  ): Promise<Result<void, AgentFailure>> {
    const agents = await store.agentsOf(personId, 'agent')
    if (!agents.ok) return agents
    const key = nameKey(name)
    const taken = agents.value.some(
      (a) => a.id !== except && a.deletedAt === null && nameKey(a.title) === key,
    )
    return taken ? fail({ _tag: 'NameTaken', name: name.trim() }) : ok(undefined)
  }

  /**
   * Gives the conversation `grants`. In the fixed mode its tools were listed when its journal
   * opened, so the change rewrites it at the person's next message (ADR 0033); in the other modes the
   * tools are listed at each call, and only a change of the skills, or of a text accepted, which its
   * instructions list, needs a rewrite, in the channels it is in too.
   */
  async function regrant(
    conversation: Conversation,
    grants: Grants,
    accepts?: ConversationChange['accepts'],
  ) {
    const skillsChanged = accepts !== undefined || !sameSkills(grants, conversation.grants)
    const rewrite = conversation.toolMode === 'fixed' || conversation.toolsChanged || skillsChanged
    if (skillsChanged) {
      // Before the change, so that one that fails on the way costs a rewrite and never misses one.
      const seats = await store.seatsOf(conversation.id)
      if (!seats.ok) return seats
      for (const { id } of seats.value) {
        const marked = await store.updateConversation(id, { toolsChanged: true })
        if (!marked.ok) return marked
      }
    }
    return store.updateConversation(conversation.id, {
      grants,
      toolsChanged: rewrite,
      ...(accepts === undefined ? {} : { accepts }),
    })
  }

  /** Refuses an organization the person may not create agents for. */
  async function mayPlace(
    personId: string,
    organizationId: string | null,
  ): Promise<Result<void, AgentFailure>> {
    if (organizationId === null) return ok(undefined)
    const allowed = await deps.authorization.may(asPerson(personId), 'agent.create', {
      kind: 'organization',
      id: organizationId,
    })
    if (!allowed.ok) return fail({ _tag: 'StorageUnavailable', cause: allowed.failure.cause })
    return allowed.value ? ok(undefined) : fail({ _tag: 'NotAMember', organizationId })
  }

  /** The skills of other people among those named to it, or in what its maker has. */
  async function othersAmong(
    personId: string,
    { skill }: Grants,
    asked: readonly string[] | null,
  ): Promise<Result<readonly string[], AgentFailure>> {
    const named = unique([...(skill ?? []), ...(asked ?? [])]) ?? []
    if (named.length === 0) return ok([])
    const found = await deps.skillsOfOthers(personId, named)
    return found.ok ? found : fail({ _tag: 'StorageUnavailable', cause: found.failure.cause })
  }

  /**
   * What limits a conversation made for `organizationId`, once the person may place it there:
   * nothing more when the person makes it, else its maker's limits; and the agent that made it,
   * whose budget it spends from (ADR 0057).
   */
  async function limitsFor(
    personId: string,
    organizationId: string | null | undefined,
    maker: Maker | undefined,
    /** The skills asked for it, by name. */
    skills: readonly string[] | null = null,
  ): Promise<
    Result<
      {
        readonly limits: MakerLimits | null
        readonly madeBy: string | null
        /** The answers its maker hands on to it (ADR 0084). */
        readonly handed: readonly Permission[]
        /** The agent that makes it, whose model it takes (ADR 0065). */
        readonly maker: Conversation | null
      },
      AgentFailure
    >
  > {
    if (maker === undefined) {
      const placed = await mayPlace(personId, organizationId ?? null)
      return placed.ok ? ok({ limits: null, madeBy: null, handed: [], maker: null }) : placed
    }
    if (maker.kind === 'program') {
      const placed = await mayPlace(personId, organizationId ?? null)
      if (!placed.ok) return placed
      const program = programNamed(maker.program ?? '')
      const held =
        program.kind === 'unknown'
          ? ok([])
          : await deps.answers.at({ kind: 'program', personId, program })
      if (!held.ok) return held
      const ofOthers = await othersAmong(personId, maker.grants, skills)
      if (!ofOthers.ok) return ofOthers
      const limits = {
        grants: maker.grants,
        organizationId: organizationId ?? null,
        ofOthers: ofOthers.value,
      }
      return ok({ limits, madeBy: null, handed: handedOn(held.value), maker: null })
    }
    const found = await owned(personId, maker.conversationId)
    if (!found.ok) return found
    if (organizationId !== undefined && organizationId !== found.value.organizationId)
      return fail({ _tag: 'OutsidePlace' })
    const placed = await mayPlace(personId, found.value.organizationId)
    if (!placed.ok) return placed
    const held = await deps.answers.at({ kind: 'agent', agentId: selfOf(found.value) })
    if (!held.ok) return held
    const ofOthers = await othersAmong(personId, found.value.grants, skills)
    if (!ofOthers.ok) return ofOthers
    const { grants } = found.value
    return ok({
      limits: {
        grants,
        organizationId: found.value.organizationId,
        ofOthers: ofOthers.value,
      },
      madeBy: found.value.id,
      handed: handedOn(held.value, maker.copies),
      maker: found.value,
    })
  }

  /**
   * Makes a conversation with the answers its maker hands on. They are there before it is, so that
   * it never acts more freely than its maker.
   */
  async function make(
    conversation: Conversation,
    handed: readonly Permission[],
    first?: Wake,
  ): Promise<Result<Conversation, AgentFailure>> {
    if (handed.length > 0) {
      const room = await store.openRoom(conversation.id, conversation.owner)
      if (!room.ok) return room
      for (const { on, answer } of handed) {
        const set = await deps.answers.set({ kind: 'agent', agentId: conversation.id }, on, answer)
        // What it was about is gone, and so is the answer.
        if (!set.ok && set.failure._tag === 'StorageUnavailable') return fail(set.failure)
      }
    }
    return store.createConversation(conversation, first)
  }

  /** The conversation's current journal, or the failure to read it. */
  const journalOf = (conversationId: string) => readOf(journal, conversationId)

  /**
   * Writes a deferred context into the journal `target` of `agent`, through its harness, which
   * opens that journal first with the agent's instructions and tools when it is empty. `key`
   * writes it once, however many times it is sent.
   */
  async function writeContext(
    agent: Conversation,
    target: string,
    text: string,
    key: string,
    note?: RewriteNote,
    /** The people other than the owner whose words `text` may hold (ADR 0082). */
    askedBy: readonly string[] = [],
  ): Promise<void> {
    const at = journalAt(deps.journal, agent.id, target, {
      ...(note ? { [REWRITE_META]: note } : {}),
      ...(askedBy.length > 0 ? { [WAKE_META]: { kind: 'wica', askedBy } } : {}),
    })
    const harness = await assembled.harness(agent, at)
    const events = harness.send(agent.id, {
      type: 'context',
      role: 'user',
      trust: 'owner',
      defer: true,
      parts: [{ type: 'text', text }],
      at: deps.now().toISOString(),
      key,
    })
    // A failure, such as another request that opened it first, shows in the journal read next.
    for await (const event of events) if (event.type === 'failed') break
  }

  /**
   * Opens the journal `target` of `agent` with its instructions and tools and the context
   * `opening`, then writes `items` after them, which are another journal's without its opening.
   * Done again, such as after a request sent twice, it keeps what is there.
   */
  async function openWith(
    agent: Conversation,
    target: string,
    opening: { readonly text: string; readonly key: string; readonly note?: RewriteNote },
    items: readonly Item[],
  ): Promise<Result<void, AgentFailure>> {
    if (items.length === 0) return ok(undefined)
    let present = await readOf(deps.journal, target)
    if (!present.ok) return present
    if (present.value.length === 0) {
      await writeContext(agent, target, opening.text, opening.key, opening.note)
      present = await readOf(deps.journal, target)
      if (!present.ok) return present
    }
    const length = present.value.length
    if (length >= 2 + items.length) return ok(undefined)
    const last = present.value[1]
    if (length !== 2 || present.value[0]?.kind !== 'opened' || last === undefined)
      return fail({ _tag: 'StorageUnavailable', cause: 'the agent could not open its journal' })
    const appended = await deps.journal
      .append(target, last.id, items)
      .then(() => null)
      .catch((cause: unknown) => cause)
    if (appended === null) return ok(undefined)
    const after = await readOf(deps.journal, target)
    if (after.ok && after.value.length >= 2 + items.length) return ok(undefined)
    return fail({ _tag: 'StorageUnavailable', cause: appended })
  }

  /**
   * The journal of the agent given to a conversation (ADR 0023): the harness opens it with the
   * agent's instructions and tools, then a note says where it comes from, then come the items of
   * the conversation, after its own opening.
   */
  const openGivenAgent = (agent: Conversation, source: Conversation, items: readonly Item[]) =>
    openWith(
      agent,
      currentJournal(agent),
      {
        text: `This conversation goes on from the conversation ${quoted(source.title)}, which had no agent. What was said there follows.`,
        key: `given:${source.id}`,
      },
      items[0]?.kind === 'opened' ? items.slice(1) : items,
    )

  /**
   * `items` of `source` for the journal of `agent`, naming its own copy of each file, since a file
   * goes with one conversation.
   */
  async function copyFiles(
    items: readonly Item[],
    source: Conversation,
    agent: Conversation,
  ): Promise<Result<readonly Item[], AgentFailure>> {
    const names = new Set(filesIn(items))
    if (!deps.files || names.size === 0) return ok(items)
    const held = await deps.files.of([source.id])
    if (!held.ok) return held
    const copies = new Map<string, string>()
    for (const file of held.value.filter(({ id }) => names.has(id))) {
      const copy = await deps.files.copy(file, { conversationId: agent.id, person: agent.owner })
      if (!copy.ok) return copy
      copies.set(file.id, copy.value.id)
    }
    return ok(await withCopies(items, copies))
  }

  /**
   * What begins every new conversation of the thread (ADR 0057): that earlier ones exist and how
   * to reach them, then the agent's general note (ADR 0058).
   */
  async function newConversationNote(
    agent: Conversation,
    before: number,
    began = THREAD_NOTE,
  ): Promise<string> {
    const general = agent.agent === null ? '' : (await generalNote(selfOf(agent))).trim()
    return [
      `${began}\n\nThis thread holds ${before === 1 ? 'one earlier conversation' : `${before} earlier conversations`}: search them with ${SEARCH_HISTORY} and read one with ${READ_HISTORY} when you need what was said there.`,
      ...(general === '' ? [] : [`${GENERAL_NOTE_HEAD}\n${general}`]),
    ].join('\n\n')
  }

  /**
   * Begins a new conversation at the end of the thread (ADR 0057), once nothing was said or done
   * there for a while: opens the next journal with the agent's instructions and tools and the note
   * that begins a conversation, and makes it the one the person sees, the journal left becoming
   * the thread's last earlier conversation. The runner calls it while it holds the agent; run again
   * after a failure, it goes on where it stopped.
   */
  async function beginConversation(
    agent: Conversation,
  ): Promise<Result<Conversation, AgentFailure>> {
    const rewrites = agent.rewrites + 1
    const target = journalId(agent.id, rewrites)
    const ended = [...agent.earlier, agent.branch]
    const left = await readOf(deps.journal, currentJournal(agent))
    if (!left.ok) return left
    const text = await newConversationNote(
      agent,
      ended.length,
      isBirthOver(left.value) ? afterBirthNote(left.value) : THREAD_NOTE,
    )
    const present = await readOf(deps.journal, target)
    if (!present.ok) return present
    if (present.value.length === 0) {
      await writeContext(agent, target, text, `conversation:${rewrites}`, 'opening')
      const written = await readOf(deps.journal, target)
      if (!written.ok) return written
      if (written.value.length === 0)
        return fail({ _tag: 'StorageUnavailable', cause: 'the new conversation was not opened' })
    }
    return store.updateConversation(agent.id, { rewrites, branch: rewrites, earlier: ended })
  }

  /**
   * Rewrites the agent's conversation (ADR 0033, 0061): opens its next journal with its
   * instructions and tools as they are now, writes there a journal up to `rewrite.before`, then a
   * note listing the tool calls that ran in the part cut, and makes that journal the one the person
   * sees. A rewrite of the journal the person sees keeps it as a branch; one of an earlier
   * conversation of the thread begins a new conversation at the end of the thread instead. Without
   * `rewrite`, the journal the person sees is written whole into the next one, which replaces it,
   * so that its tools are listed again. The runner calls it while it holds the agent, so nothing
   * else writes the journals meanwhile; run again after a failure, it goes on where it stopped.
   */
  async function rewriteJournal(
    agent: Conversation,
    rewrite: Rewrite | undefined,
  ): Promise<Result<Conversation, AgentFailure>> {
    const source = rewrite?.journal ?? agent.branch
    const anew = rewrite?.journal !== undefined && agent.earlier.includes(rewrite.journal)
    const items = await readOf(deps.journal, journalId(agent.id, source))
    if (!items.ok) return items
    const before = rewrite?.before
    const cut =
      before === undefined ? items.value.length : items.value.findIndex((i) => i.id === before)
    if (cut < 0) return ok(agent)
    const known = deps.knownTo ? await deps.knownTo(agent.owner) : ok(Known.NONE)
    if (!known.ok) return known
    const start = items.value[0]?.kind === 'opened' ? 1 : 0
    const kept = items.value.slice(start, Math.max(cut, start))
    const rewrites = agent.rewrites + 1
    const target = journalId(agent.id, rewrites)
    const opening = anew
      ? `${await newConversationNote(agent, agent.earlier.length + 1)}\n\n${TAKEN_UP_NOTE}`
      : OPENING_NOTE
    const opened = await openWith(
      agent,
      target,
      { text: opening, key: `rewrite:${rewrites}`, note: 'opening' },
      kept,
    )
    if (!opened.ok) return opened
    const after = items.value.slice(cut)
    // It holds what these calls were given, so whoever asked for them asks for the turn that reads
    // it. What others wrote and the agent only read left the conversation with the rewrite.
    const { askedBy, without } = notedFor(items.value, agent.owner, callsIn(after))
    const note = ranNote(after, sightOver(known.value, items.value), without)
    if (note !== null) {
      await writeContext(agent, target, note, `rewrite:${rewrites}:ran`, 'ran', askedBy)
      const written = await readOf(deps.journal, target)
      if (!written.ok) return written
      if (written.value.at(-1)?.meta?.[REWRITE_META] !== 'ran')
        return fail({
          _tag: 'StorageUnavailable',
          cause: 'the note of the rewrite was not written',
        })
    }
    // The model may give its next calls the identifiers of the ones it no longer sees. The harness
    // gives each call of a journal its own identifier, so none of these is a call that stays.
    // Those of an earlier conversation stay, as that conversation does.
    if (!anew) {
      const gone = callsIn(items.value.slice(cut))
      const forgotten = (await deps.services?.forget(agent.id, gone)) ?? ok(undefined)
      if (!forgotten.ok) return fail({ _tag: 'StorageUnavailable', cause: forgotten.failure })
    }
    const change: ConversationChange = anew
      ? { earlier: [...agent.earlier, agent.branch] }
      : rewrite === undefined
        ? // The new journal takes the place of the one it copies, among the branches too.
          {
            branches: agent.branches.map((b) => ({
              ...b,
              journal: b.journal === source ? rewrites : b.journal,
              parent: b.parent === source ? rewrites : b.parent,
            })),
          }
        : {
            branches: [
              ...agent.branches,
              { journal: rewrites, parent: source, at: kept.filter(isSent).length },
            ],
          }
    return store.updateConversation(agent.id, {
      ...change,
      rewrites,
      branch: rewrites,
      toolsChanged: false,
    })
  }

  /**
   * The conversation and the seats that go with it (ADR 0057): those of an agent in every channel
   * it is in, or those of a channel's agents. The conversation comes first.
   */
  async function withSeats(root: Conversation): Promise<Result<Conversation[], AgentFailure>> {
    if (root.agent !== 'agent' && root.agent !== 'channel') return ok([root])
    const seats = await store.seatsOf(root.id)
    return seats.ok ? ok([root, ...seats.value]) : seats
  }

  /**
   * Erases the conversation and the seats that go with it: their journals' streams first, then
   * their files and their shelves, then their rows, timers and webhook addresses with their index
   * entries, then the history of the index stream, which still holds their titles. Each step erases what is left, so running again
   * after a failure finishes the erasure.
   */
  async function eraseTree(root: Conversation): Promise<Result<void, AgentFailure>> {
    const tree = await withSeats(root)
    if (!tree.ok) return tree
    for (const conversation of tree.value)
      for (const id of journalsOf(conversation)) {
        const erased = await deps.log.erase(deps.streamOf(id))
        if (!erased.ok) return fail({ _tag: 'StorageUnavailable', cause: erased.failure.cause })
      }
    const programs = await deps.leavePrograms?.(tree.value.map(({ id }) => id))
    if (programs && !programs.ok)
      return fail({ _tag: 'StorageUnavailable', cause: programs.failure })
    const around = await deps.forgetRooms?.(tree.value.map(({ id }) => id))
    if (around && !around.ok) return fail({ _tag: 'StorageUnavailable', cause: around.failure })
    const files = await deps.files?.forget(tree.value.map(({ id }) => id))
    if (files && !files.ok) return files
    const shelves = await deps.shelf?.forget(tree.value.map(({ id }) => id))
    if (shelves && !shelves.ok) return shelves
    if (checks)
      for (const { id } of tree.value) {
        const erased = await checks.erase(id)
        if (!erased.ok) return erased
      }
    if (deps.services)
      for (const { id } of tree.value) {
        const forgotten = await deps.services.forget(id)
        if (!forgotten.ok) return fail({ _tag: 'StorageUnavailable', cause: forgotten.failure })
      }
    const left =
      root.agent === 'agent'
        ? await leaveChannels(root)
        : root.agent === 'channel'
          ? await orderAway(root.id, { kind: 'erase' })
          : ok(undefined)
    if (!left.ok) return left
    // The seat of an agent of someone else is counted by its own person.
    const owners = new Set(tree.value.map((it) => it.owner))
    for (const owner of owners) {
      const theirs = tree.value.filter((it) => it.owner === owner)
      const seen = await deps.seen.forget(owner, theirs.flatMap(journalsOf))
      if (!seen.ok) return seen
    }
    const rows = await store.erase(tree.value.map((c) => c.id))
    if (!rows.ok) return rows
    for (const owner of owners) {
      const trimmed = await deps.log.trim(indexStream(owner), 0)
      if (!trimmed.ok) return fail({ _tag: 'StorageUnavailable', cause: trimmed.failure.cause })
    }
    return ok(undefined)
  }

  /** Whether each of the people may talk to the room, or do more, as the authorization decides. */
  async function mayTalkTo(
    people: readonly string[],
    room: Conversation,
    action: 'conversation.talk' | 'conversation.manage' = 'conversation.talk',
  ): Promise<Result<boolean, AgentFailure>> {
    for (const person of people) {
      const may = await deps.authorization.may(asPerson(person), action, conversationResource(room))
      if (!may.ok) return fail({ _tag: 'StorageUnavailable', cause: may.failure.cause })
      if (!may.value) return ok(false)
    }
    return ok(true)
  }

  /**
   * The agent `id`, live, when the person and each of those who ask may talk to it (ADR 0082). One
   * they may not looks unknown.
   */
  async function talkedTo(
    personId: string,
    askedBy: readonly string[],
    id: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await look(id)
    if (!found.ok) return found
    const may =
      found.value === null ? ok(false) : await mayTalkTo([personId, ...askedBy], found.value)
    if (!may.ok) return may
    if (found.value === null || !may.value)
      return fail({ _tag: 'UnknownConversation', conversationId: id })
    if (found.value.deletedAt !== null) return fail({ _tag: 'InTrash', conversationId: id })
    return found.value.agent === 'agent'
      ? ok(found.value)
      : fail({ _tag: 'NotAnAgent', conversationId: id })
  }

  /**
   * The agents `ids` the person and those who ask may talk to, theirs in one organization: the
   * organization a channel of them spends for. Fails with `NotAnAgent` for one that is no agent, and
   * `OutsidePlace` when theirs are in different organizations. One of someone else spends for whom
   * its owner said.
   */
  async function membersFor(
    personId: string,
    ids: readonly string[],
    organizationId?: string | null,
    askedBy: readonly string[] = [],
  ): Promise<Result<string | null, AgentFailure>> {
    let place = organizationId
    for (const id of ids) {
      const agent = await talkedTo(personId, askedBy, id)
      if (!agent.ok) return agent
      if (agent.value.owner !== personId) continue
      if (place === undefined) place = agent.value.organizationId
      else if (place !== agent.value.organizationId) return fail({ _tag: 'OutsidePlace' })
    }
    return ok(place ?? null)
  }

  /** The person's channel out of the trash. */
  async function liveChannel(
    personId: string,
    channelId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const found = await live(personId, channelId)
    if (found.ok && channelPlace(found.value) === null)
      return fail({ _tag: 'UnknownConversation', conversationId: channelId })
    return found
  }

  /** The Wiconseils being started by this process, by identifier. */
  const starting = new Map<string, Promise<Result<Conversation, AgentFailure>>>()

  /** Makes a channel of `members`, and gives each agent its seat there. */
  async function openChannel(
    personId: string,
    title: string,
    members: readonly string[],
    between: boolean,
    madeBy: string | null,
    askedBy: readonly string[] = [],
    wiconseil?: Wiconseil,
    channelId = deps.newId(),
  ): Promise<Result<Conversation, AgentFailure>> {
    const organizationId = await membersFor(personId, members, undefined, askedBy)
    if (!organizationId.ok) return organizationId
    const made = await store.createConversation({
      id: channelId,
      owner: personId,
      organizationId: organizationId.value,
      agent: 'channel',
      madeBy,
      place: {
        kind: 'channel',
        members: [...members],
        between,
        replies: 0,
        held: null,
        ...(wiconseil === undefined ? {} : { wiconseil }),
        handing: members.map((id) => ({ kind: 'welcome', id, at: 0 })),
      },
      title,
      instructions: '',
      model: null,
      reasoning: null,
      toolMode: 'fixed',
      stopped: false,
      webhookToken: null,
      rewrites: 0,
      branch: 0,
      branches: [],
      earlier: [],
      // A channel runs nothing itself: each agent there uses what it has.
      grants: { connector: [], machine: [], skill: [], model: [] },
      toolsChanged: false,
      folder: null,
      favorite: false,
      hidden: false,
      sheet: null,
      look: null,
      createdAt: deps.now(),
      deletedAt: null,
    })
    if (!made.ok) return made
    return channels.join(made.value, members, (place) => place)
  }

  /**
   * Takes an erased agent out of the channels it was in: the conversations stay
   * (ADR 0057).
   */
  async function leaveChannels(agent: Conversation): Promise<Result<void, AgentFailure>> {
    const all = await store.channelsWith(agent.id)
    if (!all.ok) return all
    for (const channel of all.value) {
      const place = channelPlace(channel)
      if (place === null) continue
      const changed = await channels.takeOut(channel, agent.id)
      if (!changed.ok) return changed
    }
    const away = await channelsAway(agent.id)
    if (!away.ok) return away
    for (const id of away.value) {
      const left = await leaveAway(id, agent.id)
      if (!left.ok) return left
    }
    return ok(undefined)
  }

  /** Stops the turn of the conversation and holds the runs of its checks. */
  function stopWork(conversation: Conversation, by: Stopper) {
    background(runner.stop(conversation.id, by))
    background(channels.stoppedReply(conversation))
    const { owner } = conversation
    // What it and its checks asked of the person leaves their devices.
    const held = checks ? checks.stop(conversation.id) : Promise.resolve()
    background(held.then(() => notifier.settle(owner)))
  }

  /** Has what the conversations left running on machines stop, which restoring them starts no more. */
  function leavePrograms(put: readonly Conversation[]) {
    background(
      deps.leavePrograms?.(put.map(({ id }) => id)).then(() => undefined) ?? Promise.resolve(),
    )
  }

  /** Goes on with what waited while the conversation was held, and with the runs of its checks. */
  function resumeWork(conversationId: string) {
    background(runner.drain(conversationId))
    if (checks) background(checks.resume(conversationId))
  }

  /**
   * Puts the conversation in the trash, and stops its work and that of its seats, what they left
   * running on machines included.
   */
  async function putInTrash(id: string): Promise<Result<Conversation, AgentFailure>> {
    const trashed = await store.trash(id, deps.now())
    if (!trashed.ok) return trashed
    const tree = await withSeats(trashed.value)
    if (tree.ok) {
      for (const c of tree.value) stopWork(c, { kind: 'person' })
      leavePrograms(tree.value)
    }
    if (trashed.value.agent === 'channel')
      background(orderAway(id, { kind: 'stop', by: { kind: 'person' }, putAway: true }))
    return trashed
  }

  /** Takes the conversation out of the trash, and runs what waited in its queues and its seats'. */
  async function restoreTree(id: string): Promise<Result<Conversation, AgentFailure>> {
    const restored = await store.trash(id, null)
    if (!restored.ok) return restored
    const tree = await withSeats(restored.value)
    if (tree.ok) for (const c of tree.value) resumeWork(c.id)
    if (restored.value.agent === 'channel') background(orderAway(id, { kind: 'resume' }))
    return restored
  }

  /** Erases what has been in the trash for `TRASH_MS`; returns when the next one is due. */
  async function emptyTrash(): Promise<Result<Date | null, AgentFailure>> {
    const due = await store.trashedBefore(new Date(deps.now().getTime() - TRASH_MS), PURGE_BATCH)
    if (!due.ok) return due
    for (const conversation of due.value) {
      const done = await eraseTree(conversation)
      if (!done.ok) return done
    }
    const first = await store.firstTrashedAt()
    if (!first.ok) return first
    return ok(first.value === null ? null : new Date(first.value.getTime() + TRASH_MS))
  }

  /** Every conversation of the person, those in the trash included. */
  async function everything(personId: string): Promise<Result<Conversation[], AgentFailure>> {
    const found: Conversation[] = []
    for (const kind of ['agent', 'channel', 'seat', null] as const) {
      const some = await store.agentsOf(personId, kind)
      if (!some.ok) return some
      found.push(...some.value)
    }
    return ok(found)
  }

  /**
   * Whether the person of the conversation `agentId` may talk to it now, which the one
   * authorization decides (ADR 0040); a conversation that is gone is no one's to hold.
   */
  async function mayWake(agentId: string): Promise<Result<boolean, AgentFailure>> {
    const found = await store.conversation(agentId)
    if (!found.ok) return found
    const conversation = found.value
    if (conversation === null) return ok(true)
    const allowed = await deps.authorization.may(
      asPerson(conversation.owner),
      'conversation.talk',
      conversationResource(conversation),
    )
    return allowed.ok
      ? ok(allowed.value)
      : fail({ _tag: 'StorageUnavailable', cause: allowed.failure.cause })
  }

  /**
   * Whether each of those who ask may still talk to the conversation (ADR 0082). In a seat, who may
   * talk to its channel or to the agent itself may, and so does the owner of another agent of the
   * channel, whose words reach it there. An agent of someone else follows only those who may talk to
   * the agent itself, whoever writes in the channel.
   */
  async function mayAsk(
    agentId: string,
    askers: readonly string[],
  ): Promise<Result<boolean, AgentFailure>> {
    const found = await store.conversation(agentId)
    if (!found.ok) return found
    if (found.value === null) return ok(true)
    const { place } = found.value
    if (place?.kind !== 'seat') return mayTalkTo(askers, found.value)
    const agent = await store.conversation(place.agent)
    if (!agent.ok) return agent
    const channel = await store.conversation(place.channel)
    if (!channel.ok) return channel
    // Another place keeps the channels of others, where only the agent itself says who may ask it.
    if (elsewhere !== undefined && agent.value !== null && channel.value === null)
      return mayTalkTo(askers, agent.value)
    if (agent.value === null || channel.value === null) return ok(false)
    if (agent.value.owner !== channel.value.owner) return mayTalkTo(askers, agent.value)
    for (const asker of askers) {
      const inIt = await mayTalkTo([asker], channel.value)
      if (!inIt.ok) return inIt
      const toIt = inIt.value ? inIt : await mayTalkTo([asker], agent.value)
      if (!toIt.ok) return toIt
      if (!toIt.value && !(await isBehind(asker, channel.value))) return ok(false)
    }
    return ok(true)
  }

  /** Whether the person is the owner of an agent of the channel. */
  async function isBehind(personId: string, channel: Conversation): Promise<boolean> {
    for (const id of channelPlace(channel)?.members ?? []) {
      const agent = await store.conversation(id)
      if (agent.ok && agent.value?.owner === personId) return true
      if (elsewhere === undefined || !agent.ok || agent.value !== null) continue
      const owner = await elsewhere.ownerOf(id)
      if (owner.ok && owner.value === personId) return true
    }
    return false
  }

  /**
   * Takes the agent out of the channels of those who may no longer talk to it, where it would answer
   * nobody.
   */
  async function leaveOthers(agent: Conversation): Promise<void> {
    const all = await store.channelsWith(agent.id)
    for (const channel of all.ok ? all.value : []) {
      const place = channelPlace(channel)
      if (place === null || channel.owner === agent.owner) continue
      const may = await mayTalkTo([channel.owner], agent)
      if (may.ok && !may.value) await channels.takeOut(channel, agent.id)
    }
    const away = await channelsAway(agent.id)
    for (const id of away.ok ? away.value : []) {
      const owner = (await elsewhere?.ownerOf(id)) ?? ok(null)
      if (!owner.ok || owner.value === null) continue
      const may = await mayTalkTo([owner.value], agent)
      if (!may.ok || may.value) continue
      const seat = await store.conversation(seatId(id, agent.id))
      if (seat.ok && seat.value !== null) await channels.leaveFrom(seat.value)
    }
  }

  /** Ends the timers and checks of the agent whose asker may no longer talk to it (ADR 0082). */
  async function endAskedFor(agentId: string): Promise<void> {
    const [timers, watching] = [await store.timersOf(agentId), await store.checksOf(agentId)]
    if (!timers.ok || !watching.ok) return
    const gone = async (askedBy: string | null) => {
      const may = askedBy === null ? ok(true) : await mayAsk(agentId, [askedBy])
      return may.ok && !may.value
    }
    for (const { id, askedBy } of timers.value) if (await gone(askedBy)) await endTimer(agentId, id)
    for (const { id, askedBy } of watching.value)
      if (await gone(askedBy)) await checks?.cancel(agentId, id)
  }
  /** Ends what waits for an answer when whoever asked for it may no longer talk to the agent. */
  async function endCallsAsked(agentId: string): Promise<void> {
    const [found, items] = [await store.conversation(agentId), await journalOf(agentId)]
    if (!found.ok || found.value === null || !items.ok) return
    const agent = found.value
    for (const call of waitingForOthers(items.value, agent.owner, deps.now())) {
      const may = await mayAsk(agentId, whoIsKnown(call.askedBy))
      if (!may.ok || may.value) continue
      await deps.services?.refuse(agentId, call.callId, NO_LONGER)
      await wakeAgent(agent, { source: { kind: 'wica' }, input: call.refused })
    }
  }
  const endTimer = (agentId: string, id: string) => {
    const at = deps.now()
    return store.cancelTimer(agentId, id, at, keptSince(at))
  }

  /**
   * Fires what is due, once each (ADR 0007). The timers of an agent whose person may not talk to it
   * wait where they are, not fired and not moved, so they fire once when the person may again, as
   * after a time Wica was down. Returns the agents whose timers wait.
   */
  async function fireTimers(): Promise<Result<ReadonlySet<string>, AgentFailure>> {
    const now = deps.now()
    const waiting = new Set<string>()
    for (;;) {
      const due = await store.dueTimers(now, 100, [...waiting])
      if (!due.ok) return due
      let held = false
      for (const timer of due.value) {
        if (waiting.has(timer.agentId)) continue
        const allowed = await mayWake(timer.agentId)
        if (!allowed.ok) return allowed
        if (!allowed.value) {
          waiting.add(timer.agentId)
          held = true
          continue
        }
        if (timer.askedBy !== null) {
          const asks = await mayAsk(timer.agentId, [timer.askedBy])
          if (!asks.ok) return asks
          if (!asks.value) {
            const ended = await endTimer(timer.agentId, timer.id)
            if (!ended.ok) return ended
            held = true
            continue
          }
        }
        const fired = firing(timer, now)
        if (fired === null) continue
        const value =
          timer.id === DEADLINE_TIMER
            ? deadlineWake(timer.nextAt)
            : timerWake(timer, fired.last, fired.missed)
        const result = await store.fireTimer(timer, fired.next, value, now)
        if (!result.ok) return result
      }
      // What was held is left out of the next look, which ends once none is held.
      if (!held) return ok(waiting)
    }
  }

  /**
   * The agent a conversation of ADR 0074 made, or `null`. It was stored with its birth, so one cut
   * before it wrote that down is finished here.
   */
  async function alreadyBorn(
    maker: Conversation,
  ): Promise<Result<Conversation | null, AgentFailure>> {
    const found = await store.conversation(await bornId(maker))
    if (!found.ok || found.value === null) return found
    if (maker.place?.kind === 'newcomer' && maker.place.made === null) {
      // As any agent just made, before its first words, which count as unread (ADR 0075).
      await nothingSeen(found.value)
      const place = { kind: 'newcomer', made: found.value.id } as const
      const written = await store.updateConversation(maker.id, { place })
      if (!written.ok) return written
      background(runner.drain(found.value.id))
    }
    return found
  }

  /** What every conversation led by a crab of Wica is opened with. */
  const led = (key: string): LedDeps => ({
    store,
    journal: deps.journal,
    open: (conversation, note) =>
      writeContext(conversation, currentJournal(conversation), note, key, 'opening'),
    talks: async (conversation) =>
      deps.chosenModel === undefined ||
      !('unavailable' in (await chosenFor(deps.chosenModel)(conversation))),
    workFor: (conversation, organizationId) =>
      store.updateConversation(conversation.id, { organizationId }),
    now: deps.now,
    newId: deps.newId,
  })

  const withoutPlaces = (
    personId: string,
    gone: (place: ChannelTarget) => boolean,
  ): Promise<Result<void, AgentFailure>> =>
    store.setNotificationSettings(personId, (settings) => ({
      ...settings,
      targets: settings.targets.filter((it) => !gone(it)),
    }))

  /**
   * Changes where the person is notified. The accesses of the person are in another storage, which no
   * step covers with this one: what ends one removes the places after it, and here the places come
   * before the check, so whichever is last removes them.
   */
  async function addingPlaces(
    personId: string,
    still: StillHolds | undefined,
    change: (current: NotificationSettings) => NotificationSettings,
  ): Promise<Result<void, AgentFailure>> {
    let added: readonly ChannelTarget[] = []
    const kept = await store.setNotificationSettings(personId, (current) => {
      const next = change(current)
      added = next.targets.filter((it) => !isAmong(it, current.targets))
      return next
    })
    if (!kept.ok || still === undefined || added.length === 0) return kept
    const holds = await still()
    if (holds.ok && holds.value) return kept
    const removed = await withoutPlaces(personId, (it) => isAmong(it, added))
    if (!removed.ok) return removed
    return holds.ok ? fail({ _tag: 'Unauthenticated' }) : holds
  }

  /** The person's channel that others say something in, out of the trash. */
  async function channelFor(channelId: string): Promise<Result<Conversation, AgentFailure>> {
    const found = await store.conversation(channelId)
    if (!found.ok) return found
    if (found.value === null || channelPlace(found.value) === null)
      return fail({ _tag: 'UnknownConversation', conversationId: channelId })
    return found.value.deletedAt === null
      ? ok(found.value)
      : fail({ _tag: 'InTrash', conversationId: channelId })
  }

  /** The agent here that the owner of the channel may talk to, for what its place asks of it. */
  const talkedFrom = (channel: ChannelNamed, agentId: string) =>
    talkedTo(channel.owner, [], agentId)

  const neighbour: Omit<Neighbour, 'answer'> = {
    async look(id) {
      const found = await store.conversation(id)
      if (!found.ok || found.value === null) return found
      return ok({ ...found.value, instructions: '', webhookToken: null })
    },
    async welcome(joining) {
      const agent = await talkedFrom(joining.channel, joining.agentId)
      return agent.ok ? channels.greet(joining) : agent
    },
    async hand(channel, agentId, wake) {
      const agent = await talkedFrom(channel, agentId)
      if (!agent.ok) return agent
      const seat = await channels.seatOf(channel, agentId)
      if (!seat.ok) return seat
      const queued = await store.enqueue(seat.value.id, wake, deps.now())
      if (!queued.ok) return queued
      const owing = await channels.owing(seat.value, wake)
      if (owing.ok) await elsewhere?.soon()
      return owing
    },
    seat: channels.stateOf,
    doing: channels.doingOf,
    async order(id, order) {
      const seat = await store.conversation(id)
      if (!seat.ok) return seat
      if (seat.value === null || seat.value.place?.kind !== 'seat') return ok(undefined)
      switch (order.kind) {
        case 'stop':
          stopWork(seat.value, order.by)
          if (order.putAway) leavePrograms([seat.value])
          return ok(undefined)
        case 'resume':
          resumeWork(id)
          return ok(undefined)
        case 'erase':
          return eraseTree(seat.value)
        case 'branch': {
          const chosen = await whole.chooseBranch(seat.value.owner, id, order.branch)
          return chosen.ok ? ok(undefined) : chosen
        }
      }
    },
    async say(channelId, said) {
      const channel = await channelFor(channelId)
      if (!channel.ok) return channel
      return channelPlace(channel.value)?.members.includes(said.agentId)
        ? channels.sayAs(channel.value, said)
        : fail({ _tag: 'Forbidden', conversationId: channelId })
    },
    unanswered: channels.unanswered,
    async creditCame(id) {
      const found = await store.conversation(id)
      if (!found.ok) return found
      if (found.value === null) return ok(undefined)
      const items = await readOf(journal, id)
      if (!items.ok) return items
      const last = items.value.findLast(({ kind }) => kind === 'model_failed' || kind === 'message')
      const waits =
        last?.kind === 'model_failed' &&
        last.failure?._tag === 'ModelFailed' &&
        WAITS_FOR_CREDIT.has(last.failure.code ?? '')
      if (!waits) return ok(undefined)
      return wakeAgent(found.value, { source: { kind: 'person' }, input: { type: 'resume' } })
    },
    async accessChanged(id) {
      await whole.accessChanged(id)
      return ok(undefined)
    },
    async leave(channelId, agentId) {
      const channel = await store.conversation(channelId)
      if (!channel.ok) return channel
      if (channel.value === null || channelPlace(channel.value) === null) return ok(undefined)
      return channels.takeOut(channel.value, agentId)
    },
  }

  const whole: ReturnType<typeof createAgents> = {
    drain: runner.drain,
    neighbour,

    async create(personId, request, maker, id) {
      const started = await limitsFor(personId, request.organizationId, maker, request.skills)
      if (!started.ok) return started
      if (started.value.maker !== null && isNewcomer(started.value.maker)) {
        const born = await alreadyBorn(started.value.maker)
        if (!born.ok) return born
        if (born.value !== null) return ok(born.value)
      }
      const free = await nameFree(personId, request.name, null)
      if (!free.ok) return free
      const { limits, madeBy, handed, maker: making } = started.value
      const { context, folder, ...named } = { ...request, name: request.name.trim() }
      const agent = {
        ...newConversation(personId, named, 'agent', limits, madeBy, making),
        folder: folder ?? null,
        ...(id === undefined ? {} : { id }),
      }
      // The conversation in which the person asked for it makes one, once (ADR 0074). It is their
      // own from then on: it spends from its own budget, as one made in a form does.
      const asking = making !== null && isNewcomer(making) ? making : null
      const made = asking === null ? agent : { ...agent, id: await bornId(asking), madeBy: null }
      // Given a context, it runs once as it is born, and writes its instructions from it; the words
      // are its maker's, the person's own only when the person made it. It is stored with that run,
      // so none is there without what it was told.
      const birth =
        context === undefined
          ? undefined
          : birthWake(made.id, context, maker === undefined ? 'owner' : 'known')
      const created = await make(made, handed, birth)
      if (asking === null) {
        if (created.ok) await nothingSeen(created.value)
        if (created.ok && birth) background(runner.drain(made.id))
        return created
      }
      // Whether this request or another one made it, it is the same one.
      const born = await alreadyBorn(asking)
      if (!born.ok) return born
      return born.value === null ? created : ok(born.value)
    },
    async list(personId) {
      const agents = await store.agentsOf(personId, 'agent')
      return agents.ok ? ok(agents.value.filter((a) => a.deletedAt === null)) : agents
    },
    async rooms(personId) {
      const [own, gathered] = await Promise.all([
        store.agentsOf(personId, 'agent'),
        store.agentsOf(personId, 'channel'),
      ])
      if (!own.ok) return own
      if (!gathered.ok) return gathered
      return ok([...own.value, ...gathered.value].filter((it) => it.deletedAt === null))
    },
    async withoutAgent(personId) {
      const found = await store.agentsOf(personId, null)
      return found.ok
        ? ok(found.value.filter((it) => it.deletedAt === null && !isAside(it)))
        : found
    },
    get: owned,
    find: (agentId) => store.conversation(agentId),
    async workingIn(channel) {
      const place = channelPlace(channel)
      if (place === null) return ok([])
      if (elsewhere !== undefined) {
        const doing = await channels.doingIn(channel, place)
        return ok(doing.filter(({ works }) => works).map(({ agentId }) => agentId))
      }
      const seats = new Map(place.members.map((id) => [seatId(channel.id, id), id]))
      const running = await store.running([...seats.keys()], deps.now())
      return running.ok ? ok(running.value.flatMap((id) => seats.get(id) ?? [])) : running
    },
    async waitingIn(channel) {
      const place = channelPlace(channel)
      if (place === null) return []
      const doing = await channels.doingIn(channel, place)
      return doing.filter(({ asks }) => asks.length > 0).map(({ agentId }) => agentId)
    },
    cardHeldIn: (channel) => channels.cardHeldIn(channel),
    async answerAway(conversationId, writer, seen) {
      const keeper = await channels.keeperOf(conversationId)
      if (!keeper.ok) return keeper
      return (await keeper.value?.answer(conversationId, writer, seen)) ?? ok(undefined)
    },
    look,
    async rename(personId, agentId, title) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      if (agent.value.agent !== 'agent') return store.updateConversation(agentId, { title })
      const free = await nameFree(personId, title, agentId)
      if (!free.ok) return free
      return store.updateConversation(agentId, { title: title.trim() })
    },
    async setGrants(personId, agentId, wanted, accepts) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      if (agent.value.agent === null) return fail({ _tag: 'NotAnAgent', conversationId: agentId })
      // What an agent was given is its own: what its maker has changes nothing (ADR 0057).
      const had = agent.value.grants
      const { shared: named, ...lists } = {
        ...had,
        ...Object.fromEntries(
          Object.entries(wanted).map(([kind, list]) => [kind, unique(list ?? null)]),
        ),
      } as Grants
      // Every skill takes the place of a list: those of other people it named stay given.
      const kept =
        lists.skill === null && had.skill !== null && wanted.shared === undefined
          ? await othersAmong(agent.value.owner, had, null)
          : ok(named ?? [])
      if (!kept.ok) return kept
      const beside = lists.skill === null && kept.value.length > 0
      const grants: Grants = beside ? { ...lists, shared: kept.value } : lists
      if (accepts === undefined && sameGrants(grants, agent.value.grants)) return agent
      return regrant(agent.value, grants, accepts)
    },
    async setModel(personId, conversationId, model, reasoning) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      return store.updateConversation(conversationId, { model, reasoning })
    },

    async setStopped(personId, agentId, stopped, by = { kind: 'person' }) {
      const agent = await live(personId, agentId)
      if (!agent.ok) return agent
      const changed = await store.updateConversation(agentId, { stopped })
      if (changed.ok) {
        if (stopped) stopWork(agent.value, by)
        else {
          resumeWork(agentId)
          // What waited for it in the channels goes on too.
          const seats = await store.seatsOf(agentId)
          if (seats.ok) for (const { id } of seats.value) background(runner.drain(id))
        }
      }
      return changed
    },

    everything,

    async trashed(personId) {
      const all = await everything(personId)
      if (!all.ok) return all
      return ok(
        all.value
          .filter((c) => c.deletedAt !== null && c.agent !== 'seat')
          .toSorted((a, b) => (b.deletedAt?.getTime() ?? 0) - (a.deletedAt?.getTime() ?? 0)),
      )
    },
    async trash(personId, conversationId) {
      const conversation = await owned(personId, conversationId)
      if (!conversation.ok) return conversation
      if (conversation.value.deletedAt !== null) return conversation
      return putInTrash(conversationId)
    },
    async restore(personId, conversationId, name) {
      const conversation = await owned(personId, conversationId)
      if (!conversation.ok) return conversation
      if (conversation.value.deletedAt === null) return conversation
      // An agent that comes back must not share its name with another of the person's agents
      // (ADR 0034): it may come back under a new name.
      const renamed = name === undefined ? undefined : name.trim()
      if (conversation.value.agent === 'agent') {
        const free = await nameFree(personId, renamed ?? conversation.value.title, conversationId)
        if (!free.ok) return free
        if (renamed !== undefined) {
          const changed = await store.updateConversation(conversationId, { title: renamed })
          if (!changed.ok) return changed
        }
      }
      return restoreTree(conversationId)
    },
    async erase(personId, conversationId) {
      const conversation = await owned(personId, conversationId)
      if (!conversation.ok) return conversation
      if (conversation.value.deletedAt === null) return fail({ _tag: 'NotInTrash', conversationId })
      return eraseTree(conversation.value)
    },
    async eraseOwner(ownerId) {
      const all = await everything(ownerId)
      if (!all.ok) return all
      // Each one goes in the trash first, which stops its work and its timers, then goes, with the
      // seats that go with it.
      for (const conversation of all.value) {
        if (conversation.agent === 'seat') continue
        if (conversation.deletedAt === null) {
          const trashed = await putInTrash(conversation.id)
          if (!trashed.ok) return trashed
        }
        const erased = await eraseTree(conversation)
        if (!erased.ok) return erased
      }
      // What they asked agents of others for goes with them.
      const asked = await store.askedBy(ownerId)
      if (!asked.ok) return asked
      for (const { agentId, id } of asked.value.timers) {
        const ended = await endTimer(agentId, id)
        if (!ended.ok) return ended
      }
      for (const { agentId, id } of asked.value.checks) {
        const ended = checks ? await checks.cancel(agentId, id) : ok(true)
        if (!ended.ok) return ended
      }
      const forgotten = await store.forgetPerson(ownerId)
      if (!forgotten.ok) return forgotten
      const index = await deps.log.erase(indexStream(ownerId))
      return index.ok
        ? ok(undefined)
        : fail({ _tag: 'StorageUnavailable', cause: index.failure.cause })
    },

    async startConversation(personId, title, organizationId, maker) {
      const started = await limitsFor(personId, organizationId, maker)
      if (!started.ok) return started
      const { limits, madeBy, handed } = started.value
      const asked = { name: title, organizationId: organizationId ?? null }
      return make(newConversation(personId, asked, null, limits, madeBy), handed)
    },
    async openHouse(personId, organizationIds = [], language = SOURCE_LANGUAGE) {
      const id = await houseId(personId)
      const placeable: string[] = []
      for (const organizationId of organizationIds) {
        const placed = await mayPlace(personId, organizationId)
        if (placed.ok) placeable.push(organizationId)
        else if (placed.failure._tag !== 'NotAMember') return placed
      }
      return openHouse({
        ...led('house'),
        made: {
          ...newConversation(personId, { name: HOUSE_TITLE }, null, null),
          id,
          place: { kind: 'house' },
        },
        organizationIds: placeable,
        language,
      })
    },
    async openNewcomer(personId, { organizationId, chosen = false, language, of }) {
      const all = await store.agentsOf(personId, null)
      if (!all.ok) return all
      return openNewcomer({
        ...led('newcomer'),
        mayWorkFor: async (id) => {
          const placed = await mayPlace(personId, id)
          if (placed.ok) return ok(true)
          return placed.failure._tag === 'NotAMember' ? ok(false) : placed
        },
        move: (conversation, to, left) =>
          store.updateConversation(conversation.id, {
            organizationId: to,
            place: { kind: 'newcomer', made: null, ...(left === null ? {} : { left }) },
          }),
        mine: all.value.filter((c) => isNewcomer(c) && c.deletedAt === null),
        next: async (last) => ({
          ...newConversation(personId, { name: NEWCOMER_TITLE }, null, null),
          id: await newcomerId(personId, last),
          place: { kind: 'newcomer', made: null },
          // It has two tools, whose calls the person answers in words (ADR 0096).
          toolMode: 'fixed',
          // It asks the person on its page, in front of them, so nothing notifies them elsewhere.
          hidden: true,
        }),
        async bornOf(conversation) {
          if (conversation.place?.kind === 'newcomer' && conversation.place.made !== null)
            return ok(conversation.place.made)
          const born = await alreadyBorn(conversation)
          return born.ok ? ok(born.value?.id ?? null) : born
        },
        async erase(conversation) {
          const trashed = await putInTrash(conversation.id)
          if (trashed.ok) return eraseTree(conversation)
          // Another page that began the next one erased it first.
          return trashed.failure._tag === 'UnknownConversation' ? ok(undefined) : trashed
        },
        language: newcomerLanguage(language),
        of: of ?? null,
        organizationId,
        chosen,
      })
    },
    // A conversation led by a crab of Wica has its own page, and the person finds it nowhere else.
    async searchConversations(personId, query, member) {
      const found = await store.searchConversations(personId, query, 50)
      if (!found.ok) return found
      const alone = found.value.filter((c) => !isAside(c))
      if (member === undefined) return ok(alone)
      const all = await store.agentsOf(personId, 'channel')
      if (!all.ok) return all
      const words = titleWords(query)
      const joined = all.value.filter(
        (c) =>
          c.deletedAt === null &&
          readableBy(member, c) &&
          words.every((word) => c.title.toLowerCase().includes(word)),
      )
      return ok([...joined.toReversed(), ...alone].slice(0, 50))
    },
    async giveAgent(personId, conversationId, request, maker) {
      const source = await live(personId, conversationId)
      if (!source.ok) return source
      if (source.value.agent !== null) return fail({ _tag: 'HasAgent', conversationId })
      const id = await givenId(personId, conversationId)
      const existing = await store.conversation(id)
      if (!existing.ok) return existing
      if (existing.value !== null) return ok(existing.value)
      // An agent gives one that works where it works itself, whatever the conversation is for.
      const organizationId =
        request.organizationId === undefined && maker?.kind !== 'agent'
          ? source.value.organizationId
          : request.organizationId
      const started = await limitsFor(personId, organizationId, maker, request.skills)
      if (!started.ok) return started
      const free = await nameFree(personId, request.name, null)
      if (!free.ok) return free
      const agent: Conversation = {
        ...newConversation(
          personId,
          {
            ...request,
            name: request.name.trim(),
            organizationId: organizationId ?? null,
            model: request.model === undefined ? source.value.model : request.model,
            toolMode: request.toolMode ?? source.value.toolMode,
          },
          'agent',
          started.value.limits,
          started.value.madeBy,
          started.value.maker,
        ),
        id,
      }
      const items = await journalOf(conversationId)
      if (!items.ok) return items
      // The journal is written before the agent exists, so no one reads it half written.
      const room = await store.openRoom(agent.id, personId)
      if (!room.ok) return room
      // What was copied before a file that did not fit would take the room of the person for a day.
      const full = async (failure: FilesFull) => {
        await deps.shelf?.forget([agent.id])
        await deps.files?.forget([agent.id])
        return fail(failure)
      }
      const copied = await copyFiles(items.value, source.value, agent)
      if (!copied.ok) return copied.failure._tag === 'FilesFull' ? full(copied.failure) : copied
      const shelf = await deps.shelf?.copy(source.value.id, agent.id, agent.owner)
      if (shelf && !shelf.ok)
        return shelf.failure._tag === 'FilesFull'
          ? full(shelf.failure)
          : fail({ _tag: 'StorageUnavailable', cause: shelf.failure })
      const opened = await openGivenAgent(agent, source.value, copied.value)
      if (!opened.ok) return opened
      const created = await make(agent, started.value.handed)
      if (created.ok) return created
      // Another request may have created it first.
      const found = await store.conversation(id)
      return found.ok && found.value !== null ? ok(found.value) : created
    },
    async rewrite(personId, conversationId, edit) {
      const source = await live(personId, conversationId)
      if (!source.ok) return source
      if (channelPlace(source.value)?.wiconseil !== undefined) return answersOnce()
      if (source.value.agent === 'channel') return channels.rewrite(source.value, edit)
      if (source.value.stopped) return fail({ _tag: 'AgentStopped', conversationId })
      const items = await journalOf(conversationId)
      if (!items.ok) return items
      // The message may be in the journal the person sees, or in an earlier conversation of the
      // thread, the latest first (ADR 0061).
      let found: { readonly items: readonly Item[]; readonly journal?: number } = {
        items: items.value,
      }
      if (!items.value.some((item) => item.id === edit.itemId)) {
        // The same edit sent again after its rewrite ran finds its message in the new journal.
        if (edit.actionId !== undefined && sentBy(items.value, edit.actionId))
          return ok(source.value)
        for (const branch of source.value.earlier.toReversed()) {
          const before = await readOf(deps.journal, journalId(conversationId, branch))
          if (!before.ok) return before
          if (before.value.some((item) => item.id === edit.itemId)) {
            found = { items: before.value, journal: branch }
            break
          }
        }
      }
      const named = found.items.findIndex((item) => item.id === edit.itemId)
      // Regenerating names an item of the reply, which answers the last message before it.
      const at =
        edit.parts === undefined
          ? found.items.findLastIndex((item, i) => i <= named && isSent(item))
          : named
      const original = named < 0 ? undefined : found.items[at]
      if (original !== undefined && !mayEdit(original, edit.by))
        return fail({ _tag: 'NotTheirMessage', conversationId })
      const chosen = { reasoning: edit.reasoning, actionId: edit.actionId, model: edit.model }
      const message =
        original === undefined
          ? null
          : edit.parts === undefined || !isSent(original)
            ? sentAgain(original, chosen, edit.by)
            : messageWake([...edit.parts], { ...chosen, from: edit.from })
      if (original === undefined || message === null)
        return fail({ _tag: 'UnknownMessage', conversationId, itemId: edit.itemId })
      const rewrite: Rewrite = {
        before: original.id,
        from: source.value.rewrites,
        ...(found.journal === undefined ? {} : { journal: found.journal }),
      }
      const queued = await store.enqueue(conversationId, { ...message, rewrite }, deps.now())
      if (!queued.ok) return queued
      // The work under way stops first; then the queue runs the rewrite and the message.
      background(runner.stop(conversationId, { kind: 'person' }))
      return ok(source.value)
    },
    async chooseBranch(personId, conversationId, branch) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      const conversation = found.value
      if (branch === conversation.branch) return found
      const known =
        branch === rootOf(conversation.branches, conversation.branch) ||
        conversation.branches.some((b) => b.journal === branch)
      // Only the branches of the open conversation of the thread can be shown (ADR 0061).
      if (!known || !sameConversation(conversation.branches, branch, conversation.branch))
        return fail({ _tag: 'UnknownBranch', conversationId, branch })
      // The agent continues the branch the person sees, so the branch changes only between two
      // pieces of its work: holding the agent's claim keeps the runner out meanwhile.
      const holder = `${deps.holder}:branch`
      const lease = new Date(deps.now().getTime() + 60_000)
      const claimed = await store.claim(conversationId, holder, deps.now(), lease)
      if (!claimed.ok)
        return claimed.failure._tag === 'ClaimTaken'
          ? fail({ _tag: 'Working', conversationId })
          : fail(claimed.failure)
      const changed = await store.updateConversation(conversationId, { branch })
      await store.release(conversationId, holder)
      // What was queued meanwhile runs on the branch chosen.
      if (changed.ok) background(runner.drain(conversationId))
      // Each agent of a channel goes on from its own journal of the branch shown (ADR 0057).
      const seats = channelPlace(conversation)?.seatBranches?.[String(branch)] ?? {}
      for (const [agentId, seatBranch] of Object.entries(seats)) {
        const seat = await store.conversation(seatId(conversationId, agentId))
        // The seat of an agent of someone else belongs to them.
        if (seat.ok && seat.value !== null)
          await this.chooseBranch(seat.value.owner, seat.value.id, seatBranch)
        if (!seat.ok || seat.value !== null) continue
        const keeper = await channels.keeperOf(agentId)
        if (keeper.ok)
          await keeper.value?.order(seatId(conversationId, agentId), {
            kind: 'branch',
            branch: seatBranch,
          })
      }
      return changed
    },

    async createChannel(personId, request, maker) {
      const by = maker?.kind === 'agent' ? maker.conversationId : null
      const members = [...new Set([...(by === null ? [] : [by]), ...request.members])]
      if (members.length === 0) return fail({ _tag: 'NotAnAgent', conversationId: '' })
      return openChannel(personId, request.name.trim(), members, false, by)
    },
    async changeChannel(personId, channelId, change, askedBy = []) {
      const channel = await liveChannel(personId, channelId)
      if (!channel.ok) return channel
      const place = channelPlace(channel.value)
      if (place === null) return fail({ _tag: 'UnknownConversation', conversationId: channelId })
      if (
        place.wiconseil !== undefined &&
        [...(change.add ?? []), ...(change.remove ?? [])].length > 0
      )
        return answersOnce()
      const added = (change.add ?? []).filter((id) => !place.members.includes(id))
      const placed = await membersFor(
        personId,
        added,
        place.members.length > 0 ? channel.value.organizationId : undefined,
        askedBy,
      )
      if (!placed.ok) return placed
      const altered = (now: ChannelPlace): ChannelPlace => {
        const left = (change.remove ?? []).reduce(withoutMember, now)
        const members = [...left.members, ...added.filter((id) => !left.members.includes(id))]
        return { ...left, members }
      }
      const title = change.name?.trim()
      return channels.join(channel.value, added, altered, title ? { title } : {})
    },
    async startWiconseil(personId, { action, parts, members, from }) {
      // A program writes in no channel, where its words would read as the person's.
      if (from?.kind === 'program') return fail({ _tag: 'Forbidden', conversationId: '' })
      const by = from?.kind === 'agent' ? from.agentId : null
      const id = action === undefined ? deps.newId() : await wiconseilId(personId, by, action)
      const start = async (): Promise<Result<Conversation, AgentFailure>> => {
        const found = await store.conversation(id)
        if (!found.ok) return found
        const question = `question:${id}`
        if (found.value !== null) {
          const items = await journalOf(id)
          if (!items.ok) return items
          if (found.value.deletedAt !== null || items.value.some((item) => item.id === question))
            return ok(found.value)
        }
        // One that a stop left without its question goes on from there.
        const opened =
          found.value === null
            ? await openChannel(
                personId,
                titleOf(parts),
                [...new Set(members)],
                false,
                by,
                from?.kind === 'agent' ? from.askedBy : [],
                { asked: null, written: false },
                id,
              )
            : await channels.join(
                found.value,
                channelPlace(found.value)?.members ?? [],
                (place) => place,
              )
        return opened.ok ? channels.say(opened.value, parts, authorOf({ from }), question) : opened
      }
      // Sent again while the first is still at it, it waits for what that one makes.
      const started = starting.get(id) ?? start().finally(() => starting.delete(id))
      starting.set(id, started)
      return started
    },
    async writeCard(personId, channelId) {
      const channel = await liveChannel(personId, channelId)
      return channel.ok ? channels.askForCard(channel.value) : channel
    },
    async letGoOn(personId, channelId) {
      const channel = await liveChannel(personId, channelId)
      return channel.ok ? channels.goOn(channel.value) : channel
    },
    async writeToAgent(
      personId,
      fromAgentId,
      toAgentId,
      parts,
      trust,
      askedBy = [],
      readFrom = [],
    ) {
      if (fromAgentId === toAgentId) return fail({ _tag: 'NotAnAgent', conversationId: toAgentId })
      const to = await talkedTo(personId, askedBy, toAgentId)
      if (!to.ok) return to
      const all = await store.channelsWith(fromAgentId)
      if (!all.ok) return all
      const pair = [fromAgentId, toAgentId]
      const away = await channelsAway(fromAgentId)
      if (!away.ok) return away
      const known = [...all.value]
      for (const id of away.value) {
        const there = await look(id)
        if (!there.ok) return there
        if (there.value !== null) known.push(there.value)
      }
      let channel = known.find((c) => {
        const place = channelPlace(c)
        return (
          c.deletedAt === null &&
          place?.between === true &&
          place.members.length === 2 &&
          pair.every((id) => place.members.includes(id))
        )
      })
      if (channel === undefined) {
        const from = await live(personId, fromAgentId)
        if (!from.ok) return from
        const opened = await openChannel(
          personId,
          `${from.value.title} and ${to.value.title}`,
          pair,
          true,
          fromAgentId,
          askedBy,
        )
        if (!opened.ok) return opened
        channel = opened.value
      }
      const keeper = await channels.keeperOf(channel.id)
      if (!keeper.ok) return keeper
      if (keeper.value === null)
        return channels.say(channel, parts, {
          kind: 'agent',
          agentId: fromAgentId,
          trust,
          askedBy,
          readFrom,
        })
      const said = { id: deps.newId(), agentId: fromAgentId, parts, trust, askedBy, readFrom }
      const written = await keeper.value.say(channel.id, said)
      return written.ok ? ok(channel) : written
    },
    async writeSheet(personId, conversationId, sheet, revision) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      if (found.value.agent === 'seat') return fail({ _tag: 'UnknownConversation', conversationId })
      return store.writeSheet(conversationId, sheet, revision)
    },
    async writeLook(personId, agentId, changed, revision) {
      const found = await live(personId, agentId)
      if (!found.ok) return found
      if (found.value.agent !== 'agent')
        return fail({ _tag: 'UnknownConversation', conversationId: agentId })
      return store.writeLook(agentId, changed, revision)
    },
    async arrange(personId, conversationId, arrangement) {
      const found = await owned(personId, conversationId)
      if (!found.ok) return found
      if (found.value.agent === 'seat') return fail({ _tag: 'UnknownConversation', conversationId })
      const folder =
        arrangement.folder === undefined ? {} : { folder: arrangement.folder?.trim() || null }
      if (arrangement.hidden === true) notifier.settle(personId)
      return store.updateConversation(conversationId, {
        ...folder,
        ...(arrangement.favorite === undefined ? {} : { favorite: arrangement.favorite }),
        ...(arrangement.hidden === undefined ? {} : { hidden: arrangement.hidden }),
      })
    },

    async markSeen(personId, marks) {
      const kept: SeenMark[] = []
      /** Marks of rooms others share with them, which may live elsewhere. */
      const theirs: { readonly mark: SeenMark; readonly room: string }[] = []
      for (const mark of marks) {
        const { conversationId, rewrites } = journalOfName(mark.journal)
        const found = await owned(personId, conversationId)
        if (found.ok && rewrites <= found.value.rewrites) kept.push(mark)
        else if (found.ok) continue
        else if (found.failure._tag === 'StorageUnavailable') return found
        else theirs.push({ mark, room: roomGivenIn(mark.journal) ?? conversationId })
      }
      if (theirs.length > 0) {
        const shared = await deps.sharedRooms(personId)
        if (!shared.ok) return fail({ _tag: 'StorageUnavailable', cause: shared.failure })
        kept.push(...theirs.filter(({ room }) => shared.value.has(room)).map(({ mark }) => mark))
      }
      const marked = await deps.seen.mark(personId, kept)
      if (marked.ok && kept.length > 0) notifier.settle(personId)
      return marked
    },

    async send(personId, agentId, parts, options) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      if (agent.value.agent === 'channel') {
        if (agent.value.deletedAt !== null)
          return fail({ _tag: 'InTrash', conversationId: agentId })
        const from = options?.from
        // An agent writes there as itself, and only where it is; the person writes as themselves,
        // in Wica or in their editor. A program writes in no channel, where its words would read
        // as the person's.
        if (
          from?.kind === 'program' ||
          (from?.kind === 'agent' && !channelPlace(agent.value)?.members.includes(from.agentId))
        )
          return fail({ _tag: 'Forbidden', conversationId: agentId })
        if (channelPlace(agent.value)?.wiconseil !== undefined) return answersOnce()
        const said = await channels.say(agent.value, parts, authorOf(options))
        return said.ok ? ok(undefined) : said
      }
      // A conversation started with no title takes it from its first message, before the message
      // goes in, so a failure leaves nothing sent.
      const title = agent.value.title === '' ? titleOf(parts) : ''
      if (title !== '') {
        const titled = await store.updateConversation(agentId, { title })
        if (!titled.ok) return titled
      }
      return wakeAgent(agent.value, messageWake([...parts], options))
    },
    async hasMessage(personId, conversationId, actionId) {
      const found = await owned(personId, conversationId)
      if (!found.ok) return found
      // Read before the journals: a message is written there before it leaves the queue.
      const queue = await store.queued(conversationId)
      if (!queue.ok) return queue
      if (queue.value.some(({ key }) => key === `message:${actionId}`)) return ok(true)
      // The one shown first, where it most likely is; it may be older than others (ADR 0061).
      const { branch, rewrites } = found.value
      const others = Array.from({ length: rewrites + 1 }, (_, back) => rewrites - back)
      for (const n of [branch, ...others.filter((it) => it !== branch)]) {
        const items = await readOf(deps.journal, journalId(conversationId, n))
        if (!items.ok) return items
        if (sentBy(items.value, actionId)) return ok(true)
      }
      return ok(false)
    },
    async seatsAnswered(personId, conversationId, parts, writer, seen) {
      const found = await owned(personId, conversationId)
      if (!found.ok) return found
      return channels.answeredBy(found.value, parts, writer, seen)
    },
    async waitingInput(personId, conversationId, callId) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      const items = await journalOf(found.value.id)
      if (!items.ok) return items
      const call = replay(items.value).calls.find((c) => c.callId === callId)
      const waits = call?.permission === 'pending' && call.result !== 'final' && !call.outcome
      return ok(waits ? { input: call.input, tool: call.tool } : null)
    },
    async goesOn(conversationId, callId) {
      const found = await store.conversation(conversationId)
      if (!found.ok || found.value === null) return true
      const items = await journalOf(conversationId)
      if (!items.ok) return true
      const state = replay(items.value)
      if (callId === undefined) return state.failed || state.needsAnswer
      const call = state.calls.findLast((it) => it.callId === callId)
      return call !== undefined && call.result !== 'final' && !call.outcome
    },
    async stillAsked(personId, conversationId, callId) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      const { id, owner } = found.value
      const items = await journalOf(id)
      if (!items.ok) return items
      const call = replay(items.value).calls.findLast((it) => it.callId === callId)
      if (call === undefined) return ok(true)
      if (call.permission !== 'pending' || call.result === 'final' || call.outcome) return ok(false)
      return mayAsk(id, whoIsKnown(begunForCall(items.value, owner, callId)))
    },
    async lastingPermission(personId, conversationId, callId) {
      const found = await live(personId, conversationId)
      if (!found.ok) return found
      const items = await journalOf(found.value.id)
      if (!items.ok) return items
      const request = pendingCall(items.value, found.value.id, callId)
      if (request === null) return ok({ ...NOTHING_LASTS, askedBy: [] })
      const asked = asAsked(found.value, items.value, callId)
      const lasting = await lastingPermission(
        {
          permissions: deps.permissions,
          ...(deps.services ? { services: deps.services } : {}),
        },
        asked,
        { ...request, at: deps.now().toISOString() },
      )
      return ok({ ...lasting, askedBy: asked.begunBy ?? [] })
    },
    async decide(personId, agentId, callId, decision, inWords) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, permissionDecision(callId, decision, inWords))
    },
    async answer(personId, agentId, callId, answer, from) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, {
        source: sourceOf(from),
        input: {
          type: 'tool_outcome',
          callId,
          output: answerParts(answer),
          // The person's answer leaves the turn the trust it had.
          ...(from === undefined || from.kind === 'editor' ? {} : { trust: trustOf(from) }),
        },
      })
    },
    async answerTool(personId, agentId, callId, answer, from) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, {
        source: sourceOf(from),
        input: { type: 'tool_answer', callId, answer },
      })
    },
    mayAsk: (conversationId, askers) => mayAsk(conversationId, whoIsKnown(askers)),
    async accessChanged(conversationId) {
      const found = await store.conversation(conversationId)
      if (!found.ok) return
      if (found.value === null) {
        const keeper = await channels.keeperOf(conversationId)
        if (keeper.ok) await keeper.value?.accessChanged(conversationId)
        return
      }
      const seats = await store.seatsOf(conversationId)
      await Promise.all(
        [conversationId, ...(seats.ok ? seats.value.map(({ id }) => id) : [])].map((id) =>
          Promise.all([runner.accessChanged(id), endAskedFor(id), endCallsAsked(id)]),
        ),
      )
      if (found.value.agent === 'agent') await leaveOthers(found.value)
    },
    async interrupt(personId, agentId, by = { kind: 'person' }) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      for (const member of channelPlace(agent.value)?.members ?? []) {
        const seat = await store.conversation(seatId(agentId, member))
        if (!seat.ok) return seat
        if (seat.value) stopWork(seat.value, by)
      }
      stopWork(agent.value, by)
      return agent.value.agent === 'channel'
        ? orderAway(agentId, { kind: 'stop', by })
        : ok(undefined)
    },
    async creditCame(id) {
      const here = await store.conversation(id)
      if (!here.ok) return here
      if (here.value !== null || elsewhere === undefined) return neighbour.creditCame(id)
      const owner = await elsewhere.ownerOf(id)
      if (!owner.ok) return owner
      return owner.value === null || owner.value === elsewhere.person
        ? ok(undefined)
        : elsewhere.of(owner.value).creditCame(id)
    },
    async resume(personId, agentId) {
      const agent = await owned(personId, agentId)
      if (!agent.ok) return agent
      return wakeAgent(agent.value, { source: { kind: 'person' }, input: { type: 'resume' } })
    },

    async setTimer(
      personId,
      agentId,
      request,
      setBy = 'person',
      askers = [],
      read = [],
      repeats = false,
    ) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const planned = plan(request, deps.now())
      if ('error' in planned) return fail({ _tag: 'InvalidTimer', reason: planned.error })
      const asker = askerOfLater(
        askers,
        read,
        await writersNamed(read, deps.personName),
        '',
        repeats,
      )
      if ('error' in asker) return fail({ _tag: 'InvalidTimer', reason: asker.error })
      const timer = {
        id: `timer-${deps.newId()}`,
        agentId,
        setBy,
        askedBy: asker.askedBy,
        note: request.note,
        nextAt: planned.nextAt,
        everyMs: planned.everyMs,
        movedFrom: null,
      }
      const set = await store.setTimer(timer)
      return set.ok ? ok(timer) : set
    },
    async cancelTimer(personId, agentId, timerId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const now = deps.now()
      return store.cancelTimer(agentId, timerId, now, keptSince(now))
    },
    async restoreTimer(personId, agentId, timerId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const restored = await store.restoreTimer(agentId, timerId, keptSince(deps.now()))
      if (!restored.ok) return restored
      return restored.value === null
        ? fail({ _tag: 'InvalidTimer', reason: 'this timer can no longer be put back' })
        : ok(restored.value)
    },
    async postponeTimer(personId, agentId, timerId, move) {
      const waiting = await this.timers(personId, agentId)
      if (!waiting.ok) return waiting
      const timer = waiting.value.find(({ id }) => id === timerId)
      const to = postponed(timer, move, deps.now())
      if ('_tag' in to) return fail(to)
      const moved = await store.moveTimer(timer!, to)
      if (!moved.ok) return moved
      if (moved.value) return ok({ ...timer!, ...to })
      // It fired, moved or was cancelled in between: read again, it says which.
      return this.postponeTimer(personId, agentId, timerId, move)
    },
    async timers(personId, agentId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const timers = await store.timersOf(agentId)
      return timers.ok ? ok(timers.value.filter(({ id }) => id !== DEADLINE_TIMER)) : timers
    },

    async checks(personId, agentId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      return store.checksOf(agentId)
    },
    async cancelCheck(personId, agentId, checkId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const cancelled = checks ? await checks.cancel(agentId, checkId) : ok(false)
      if (cancelled.ok && cancelled.value) notifier.settle(personId)
      return cancelled
    },
    async restoreCheck(personId, agentId, checkId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const restored = checks ? await checks.restore(agentId, checkId) : ok(null)
      if (!restored.ok) return restored
      if (restored.value === 'full')
        return fail({
          _tag: 'TooManyChecks',
          reason: `this agent has ${MOST_CHECKS} other checks: cancel one, then put this one back`,
        })
      return restored.value === null
        ? fail({ _tag: 'InvalidTimer', reason: 'this check can no longer be put back' })
        : ok(restored.value)
    },
    async checkAnswered(personId, agentId, checkId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const answered = checks ? await checks.answered(agentId, checkId) : ok(undefined)
      if (answered.ok) notifier.settle(personId)
      return answered
    },

    async newWebhook(personId, agentId) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      const token = deps.newToken()
      const changed = await store.updateConversation(agentId, { webhookToken: token })
      return changed.ok ? ok(token) : changed
    },
    async receiveWebhook(token, body, requestId) {
      const agent = await store.agentByWebhook(token)
      if (!agent.ok) return agent
      // The address of an agent in the trash waits with it, and answers as unknown meanwhile.
      if (agent.value === null || agent.value.deletedAt !== null) return ok(false)
      const woken = await wakeAgent(agent.value, webhookWake(body, requestId))
      return woken.ok ? ok(true) : woken
    },
    async mcpNotification(agentId, server, body, notificationId) {
      const agent = await store.conversation(agentId)
      if (!agent.ok) return agent
      if (agent.value === null)
        return fail({ _tag: 'UnknownConversation', conversationId: agentId })
      return wakeAgent(agent.value, mcpWake(server, body, notificationId))
    },
    async pageMessage(agentId, callId, body, key, about) {
      const agent = await store.conversation(agentId)
      if (!agent.ok) return agent
      if (agent.value === null)
        return fail({ _tag: 'UnknownConversation', conversationId: agentId })
      const items = await journalOf(agentId)
      if (!items.ok) return items
      // What the page says was written for whoever asked for the page, whoever acts in it. The words
      // the agent had only read limit what comes of it, and never keep the person's own act out.
      const shown = askedForPage(items.value, agent.value.owner, callId) ?? {
        by: [],
        left: [UNKNOWN_ASKER],
      }
      const words = about?.from ?? allOf(shown)
      const by = union(
        about?.by ?? [],
        words.filter((id) => shown.by.includes(id)),
      )
      const from = words.filter((id) => !by.includes(id))
      return wakeAgent(agent.value, pageWake(callId, body, key, { kept: about?.kept, by, from }))
    },
    async backgroundOutcome(agentId, callId, output, isError) {
      const agent = await store.conversation(agentId)
      if (!agent.ok) return agent
      if (agent.value === null)
        return fail({ _tag: 'UnknownConversation', conversationId: agentId })
      // An outcome reaches a stopped agent too: the call it ends was made before the stop.
      const queued = await store.enqueue(
        agentId,
        backgroundOutcomeWake(callId, [...output], isError),
        deps.now(),
      )
      if (!queued.ok) return queued
      background(runner.drain(agentId))
      return ok(undefined)
    },

    async setBudget(personId, agentId, cap) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      // A budget given to an agent another one made is its own: it no longer spends from its
      // maker's (ADR 0057).
      const own = cap === null ? agent.value : { ...agent.value, madeBy: null }
      const path = await budgetPath(store, own)
      if (!path.ok) return path
      const set = await deps.quotas.setCap(path.value, cap)
      if (!set.ok)
        return set.failure._tag === 'StorageUnavailable'
          ? fail(set.failure)
          : fail({ _tag: 'InvalidLimit', reason: set.failure._tag })
      if (own.madeBy === agent.value.madeBy) return ok(undefined)
      const changed = await store.updateConversation(agentId, { madeBy: null })
      return changed.ok ? ok(undefined) : changed
    },
    async setWakeLimit(personId, agentId, daily) {
      const agent = await ownAgent(personId, agentId)
      if (!agent.ok) return agent
      // A limit given to an agent another one made is its own, as a budget is (ADR 0057).
      const own = daily === null ? agent.value : { ...agent.value, madeBy: null }
      const path = await budgetPath(store, own)
      if (!path.ok) return path
      const set = await deps.quotas.setWakeLimit(path.value, daily)
      if (!set.ok)
        return set.failure._tag === 'StorageUnavailable'
          ? fail(set.failure)
          : fail({ _tag: 'InvalidLimit', reason: set.failure._tag })
      if (own.madeBy === agent.value.madeBy) return ok(undefined)
      const changed = await store.updateConversation(agentId, { madeBy: null })
      return changed.ok ? ok(undefined) : changed
    },

    notificationSettings: (personId) => store.notificationSettings(personId),
    notificationChannels: () => deps.channels().map((c) => c.channel),
    async setNotificationSettings(personId, settings, confirmLink, still) {
      const offered = new Set(deps.channels().map((c) => c.channel))
      const missing = settings.targets.find((target) => !offered.has(target.channel))
      if (missing) {
        return fail({
          _tag: 'NotOffered',
          reason: `This server sends no notification by ${missing.channel}.`,
        })
      }
      const before = await store.notificationSettings(personId)
      if (!before.ok) return before
      const known = new Map(
        before.value.targets.flatMap((t) =>
          t.channel === 'email' && t.confirmation ? [[t.address, t.confirmation] as const] : [],
        ),
      )
      // The links sent in the last day stay valid, so an address removed and given again waits
      // for the link it already received instead of receiving another.
      const dayAgo = deps.now().getTime() - CONFIRMATION_WINDOW_MS
      const sent = (before.value.confirmationsSent ?? []).filter(
        (s) => Date.parse(s.sentAt) > dayAgo,
      )
      const targets: ChannelTarget[] = []
      const devices = new Map(devicesIn(before.value).map((device) => [device.endpoint, device]))
      for (const target of settings.targets) {
        if (isDevice(target)) {
          // A device adds itself (`addNotificationDevice`): the settings only choose
          // among those known, and what is important enough for each.
          const device = devices.get(target.endpoint)
          if (device !== undefined) targets.push({ ...device, minimum: target.minimum })
          continue
        }
        const confirming = deps.channels().find((c) => c.channel === target.channel)?.confirm
        if (target.channel !== 'email' || confirming === undefined) {
          targets.push(target)
          continue
        }
        // Whatever the request says, an address is confirmed only by the link sent to it.
        const given = { channel: target.channel, address: target.address, minimum: target.minimum }
        const confirmation = known.get(target.address)
        if (confirmation) {
          targets.push({ ...given, confirmation })
          continue
        }
        const recent = sent.findLast((s) => s.address === target.address)
        if (recent) {
          const { tokenHash, sentAt } = recent
          targets.push({ ...given, confirmation: { state: 'pending', tokenHash, sentAt } })
          continue
        }
        if (sent.length >= DAILY_CONFIRMATIONS)
          return fail({
            _tag: 'DailyLimitReached',
            reason: `Wica sends at most ${DAILY_CONFIRMATIONS} confirmation emails a day.`,
          })
        // The link goes out before the settings are kept, so a kept pending address had one.
        const token = deps.newToken()
        const delivered = await confirming(
          given,
          confirmLink(`${personId}.${token}`),
          await deps.languageOf(personId),
        )
        if (!delivered.ok)
          return fail({
            _tag: 'NotOffered',
            reason: `Wica could not send the confirmation to ${target.address}.`,
          })
        const tokenHash = await sha256(token)
        const sentAt = deps.now().toISOString()
        sent.push({ address: target.address, tokenHash, sentAt })
        targets.push({ ...given, confirmation: { state: 'pending', tokenHash, sentAt } })
      }
      // One left out stays: `removeNotificationDevice` alone removes it, which nobody else undoes.
      const named = new Set(settings.targets.flatMap((t) => ('endpoint' in t ? [t.endpoint] : [])))
      targets.push(...[...devices.values()].filter(({ endpoint }) => !named.has(endpoint)))
      return addingPlaces(personId, still, (current) => ({
        ...current,
        // A device that left meanwhile stays gone.
        targets: targets.filter((it) => !isDevice(it) || isAmong(it, current.targets)),
        quietHours: settings.quietHours,
        confirmationsSent: sent,
      }))
    },
    async notificationKey() {
      const channel = deps.channels().find((c) => c.publicKey !== undefined)
      if (channel?.publicKey === undefined) return NO_DEVICES
      const key = await channel.publicKey()
      if (key.ok) return key
      console.error('no key for the notifications of browsers', key.failure)
      return fail({ _tag: 'NotOffered', reason: 'Wica could not make its key for notifications.' })
    },
    async addNotificationDevice(personId, given, still) {
      const channel = deps.channels().find((c) => c.channel === given.channel)
      if (channel === undefined) return NO_DEVICES
      const theirs = await channel.belongsTo?.(given.endpoint, personId)
      if (theirs !== undefined && !(theirs.ok && theirs.value)) return NO_DEVICES
      const { replaces, ...device } = { replaces: undefined, ...given }
      let full = false
      const added = await addingPlaces(personId, still, (settings) => {
        const { targets } = settings
        const before = devicesIn(settings).find(
          ({ endpoint }) => endpoint === device.endpoint || endpoint === replaces,
        )
        const target: DeviceTarget = {
          minimum: before?.minimum ?? 'low',
          addedAt: before?.addedAt ?? deps.now().toISOString(),
          ...device,
          off: false,
        }
        const others = targets.filter(
          (it) =>
            !isDevice(it) || (it.endpoint !== device.endpoint && it.endpoint !== before?.endpoint),
        )
        full = others.length >= MAX_TARGETS
        if (full) return settings
        // The device keeps its place in the list when its address changes.
        const at = before === undefined ? others.length : targets.indexOf(before)
        return { ...settings, targets: others.toSpliced(at, 0, target) }
      })
      return full && added.ok
        ? fail({
            _tag: 'NotOffered',
            reason: `Notifications arrive in at most ${MAX_TARGETS} places: remove one first.`,
          })
        : added
    },
    async turnNotificationDevice(personId, endpoint, on) {
      let known = false
      const turned = await store.setNotificationSettings(personId, (settings) => ({
        ...settings,
        targets: settings.targets.map((it) => {
          if (!isDevice(it) || it.endpoint !== endpoint) return it
          known = true
          return { ...it, off: !on }
        }),
      }))
      return turned.ok && !known ? fail({ _tag: 'UnknownDevice' }) : turned
    },
    removeNotificationPlaces: withoutPlaces,
    removeNotificationDevice: (personId, endpoint) =>
      withoutPlaces(personId, (it) => isDevice(it) && it.endpoint === endpoint),
    testNotifications: (personId) => notifier.test(personId),
    waitingNotifications: (personId) => notifier.waiting(personId),
    async confirmTarget(personId, token) {
      const [owner, secret] = splitToken(token)
      if (owner !== personId || secret === '') return fail({ _tag: 'UnknownConfirmation' })
      const tokenHash = await sha256(secret)
      const at = deps.now().toISOString()
      let confirmed: string | null = null
      const kept = await store.setNotificationSettings(personId, (settings) => ({
        ...settings,
        targets: settings.targets.map((it) => {
          if (
            it.channel !== 'email' ||
            it.confirmation?.state !== 'pending' ||
            it.confirmation.tokenHash !== tokenHash
          )
            return it
          confirmed = it.address
          return { ...it, confirmation: { state: 'confirmed' as const, at } }
        }),
      }))
      if (!kept.ok) return kept
      return confirmed === null ? fail({ _tag: 'UnknownConfirmation' }) : ok(confirmed)
    },

    async tick() {
      const fired = await fireTimers()
      if (!fired.ok) return fired
      const looked = checks ? await checks.runDue() : ok<ReadonlySet<string>>(new Set())
      if (!looked.ok) return looked
      const waiting = fired.value
      const sent = await notifier.sendDue()
      if (!sent.ok) return sent
      const queued = await store.agentsWithQueue()
      if (!queued.ok) return queued
      for (const agentId of queued.value) background(runner.drain(agentId))
      const cut = await channels.takeUp()
      if (!cut.ok) return cut
      const trashDue = await emptyTrash()
      if (!trashDue.ok) return trashDue
      const shelfDue = (await deps.shelf?.sweep()) ?? ok(null)
      if (!shelfDue.ok) return shelfDue
      const timerDue = await store.nextTimerAt([...waiting])
      if (!timerDue.ok) return timerDue
      // The timers that wait have no moment of their own, so they are looked at again.
      const checkDue = checks ? await store.nextCheckAt([...looked.value]) : ok(null)
      if (!checkDue.ok) return checkDue
      const notificationDue = await notifier.nextAt()
      if (!notificationDue.ok) return notificationDue
      const waits = waiting.size + looked.value.size > 0
      const again = waits ? new Date(deps.now().getTime() + WAITING_AGAIN_MS) : null
      const due = [cut, timerDue, checkDue, trashDue, shelfDue, notificationDue]
      return ok(due.reduce<Date | null>((first, it) => earlier(first, it.value), again))
    },
  }
  return whole
}
