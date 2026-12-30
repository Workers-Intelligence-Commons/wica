// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values.

import {
  INDEX_AGENT_PREFIX,
  INDEX_CHANNEL_PREFIX,
  INDEX_CONVERSATION_PREFIX,
  INDEX_SEAT_PREFIX,
  INDEX_CHECK_PREFIX,
  INDEX_SHEET_PREFIX,
  INDEX_TIMER_PREFIX,
  type IndexCheck,
  type IndexSheet,
  type IndexTimer,
} from '@workers-intelligence-commons/wica-client/api'
import { type SQL, sql } from 'drizzle-orm'
import { indexStream, journalId } from '@workers-intelligence-commons/wica-client/protocol'
import { NO_GRANT } from '../../authz/port.ts'
import { type Look, lookView } from '../../look/port.ts'
import { type Sheet, sheetView } from '../../sheet/port.ts'
import type { ChangeInput, Json } from '../../sync/port.ts'
import {
  type Branch,
  type Check,
  type CheckAnswer,
  type CheckChange,
  type CheckRun,
  currentJournal,
  DEADLINE_TIMER,
  journalsOf,
  type Conversation,
  type ConversationChange,
  type KeptNotification,
  type NotificationSettings,
  type Place,
  type QueuedWake,
  type Stopper,
  type Timer,
  type Urgency,
  type Wake,
  wiconseilOf,
} from '../port.ts'

export type ConversationRow = {
  id: string
  owner: string
  organizationId: string | null
  agent: string | null
  madeBy: string | null
  /** Where a channel or a seat stands (ADR 0057), as JSON, without the Wicamarades of a channel. */
  place: string | null
  /** The Wicamarades of a channel, as a JSON list in the order they joined; `null` for none. */
  members: string | null
  title: string
  instructions: string
  model: string | null
  reasoning: string | null
  toolMode: string
  stopped: boolean
  webhookToken: string | null
  rewrites: number
  branch: number
  /** The branches (ADR 0061) and the earlier conversations of the thread (ADR 0057), as JSON. */
  branches: string | null
  earlier: string | null
  toolsChanged: boolean
  folder: string | null
  favorite: boolean
  hidden: boolean
  /** The sheet on the wall (ADR 0102), as JSON. */
  sheet: string | null
  /** What the crab wears and the room holds (ADR 0108), as JSON. */
  look: string | null
  createdAt: Date
  deletedAt: Date | null
}

/** The place of a row, with the Wicamarades of a channel, which are in their own table. */
function placeOf(place: string | null, members: string | null): Place | null {
  if (place === null) return null
  const { away, ...kept } = JSON.parse(place) as Place & { readonly away?: Away }
  if (kept.kind !== 'channel') return kept
  const here = members === null ? [] : (JSON.parse(members) as string[])
  if (away === undefined) return { ...kept, members: here }
  const there = (id: string) => away.ids.includes(id) || here.includes(id)
  return { ...kept, members: away.order.filter(there) }
}

/**
 * The Wicamarades of a channel that another database keeps, which the table of those of this one
 * cannot name (ADR 0082), with the order of all of them.
 */
type Away = {
  readonly ids: readonly string[]
  readonly order: readonly string[]
}

/** The place as its column keeps it; `away` are the Wicamarades of a channel kept elsewhere. */
function placeColumn(place: Place | null, away: readonly string[]): string | null {
  if (place?.kind !== 'channel') return place === null ? null : JSON.stringify(place)
  const { members: order, ...kept } = place
  return JSON.stringify(away.length === 0 ? kept : { ...kept, away: { ids: away, order } })
}

/**
 * The columns that read the Wicamarades of a channel in their table, which `listed` makes one JSON
 * list of, in the order of `position`.
 */
export const membersRead = (listed: SQL) => {
  const there = sql`from channel_members where channel_id = conversations.id`
  return {
    members: sql<
      string | null
    >`(select ${listed} from (select * ${there} order by position) as there)`,
  }
}

/** The conversation once `change` was written over `before`. */
export const changedConversation = (before: Conversation, change: ConversationChange) =>
  ({
    ...before,
    ...Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)),
    grants: NO_GRANT,
  }) as Conversation

/** The rows of the Wicamarades of a channel; none for any other conversation. */
export const membersOf = (
  channelId: string,
  place: Place | null | undefined,
  away: readonly string[] = [],
) =>
  place?.kind === 'channel'
    ? place.members
        .map((agentId, position) => ({ channelId, agentId, position }))
        .filter(({ agentId }) => !away.includes(agentId))
    : []

export const toConversation = ({
  branches,
  earlier,
  place,
  members,
  sheet,
  look,
  ...row
}: ConversationRow): Conversation => ({
  ...row,
  place: placeOf(place, members),
  branches: branches === null ? [] : (JSON.parse(branches) as Branch[]),
  earlier: earlier === null ? [] : (JSON.parse(earlier) as number[]),
  sheet: sheet === null ? null : (JSON.parse(sheet) as Sheet),
  look: look === null ? null : (JSON.parse(look) as Look),
  agent: row.agent as Conversation['agent'],
  reasoning: row.reasoning as Conversation['reasoning'],
  toolMode: row.toolMode as Conversation['toolMode'],
  // Who keeps what a Wicamarade is given says it (ADR 0084).
  grants: NO_GRANT,
})

/** A list kept as JSON text, `null` when empty. */
const listOrNull = (list: readonly unknown[]) => (list.length === 0 ? null : JSON.stringify(list))

export const sheetColumn = (sheet: Sheet | null) => (sheet === null ? null : JSON.stringify(sheet))
export const lookColumn = (look: Look | null) => (look === null ? null : JSON.stringify(look))

/** The columns of a conversation's row that hold the conversation itself. */
export const conversationColumns = (
  { grants: _grants, branches, earlier, place, sheet, look, ...conversation }: Conversation,
  away: readonly string[] = [],
): Omit<ConversationRow, 'members'> => ({
  ...conversation,
  place: placeColumn(place, away),
  branches: listOrNull(branches),
  earlier: listOrNull(earlier),
  sheet: sheetColumn(sheet),
  look: lookColumn(look),
})

/**
 * The journal heads erasing conversations removes: those of the identifiers asked for, and of
 * every journal the conversations found may hold (ADR 0033).
 */
export const journalHeads = (ids: readonly string[], erased: readonly Conversation[]): string[] => [
  ...new Set([...ids, ...erased.flatMap(journalsOf)]),
]

/** The text a stop request keeps of who asked; the person, who asks most often, is `null`. */
export const stopByColumn = (by: Stopper): string | null =>
  by.kind === 'person' ? null : JSON.stringify(by)

/** Who asked for a stop, from the columns of a request that exists. */
export const stopperOf = (stopBy: string | null): Stopper =>
  stopBy === null ? { kind: 'person' } : (JSON.parse(stopBy) as Stopper)

/**
 * What the columns of the grants and rules of before ADR 0084 hold once those are in their tables,
 * and from the start in every newer conversation: nothing given and no rule.
 */
export const EMPTIED = {
  connectors: '[]',
  machines: '[]',
  skills: '[]',
  models: '[]',
  temporaryGrants: null,
  rules: null,
} as const

/** The columns a new conversation's row starts with, beyond the conversation itself. */
export const newConversationRow = (conversation: Conversation, away: readonly string[] = []) => ({
  ...conversationColumns(conversation, away),
  ...EMPTIED,
  memory: '',
  queueSeq: 0,
  claimHolder: null,
  claimUntil: null,
  stopRequested: false,
  stopBy: null,
})

/** The columns `change` sets; absent fields stay as they are. */
export const changedColumns = (
  { grants: _grants, branches, earlier, place, ...change }: ConversationChange,
  away: readonly string[] = [],
): Partial<Omit<ConversationRow, 'members'>> =>
  Object.fromEntries(
    Object.entries({
      ...change,
      ...(place === undefined ? {} : { place: placeColumn(place, away) }),
      ...(branches === undefined ? {} : { branches: listOrNull(branches) }),
      ...(earlier === undefined ? {} : { earlier: listOrNull(earlier) }),
    }).filter(([, v]) => v !== undefined),
  ) as Partial<Omit<ConversationRow, 'members'>>

/** The key of a conversation's entry in its person's index stream. */
const indexKey = (conversation: Conversation) =>
  `${
    conversation.agent === null
      ? INDEX_CONVERSATION_PREFIX
      : conversation.agent === 'channel'
        ? INDEX_CHANNEL_PREFIX
        : conversation.agent === 'seat'
          ? INDEX_SEAT_PREFIX
          : INDEX_AGENT_PREFIX
  }${conversation.id}`

/** How the person arranged it (ADR 0057), absent when as it was before anyone arranged anything. */
const arranged = ({ folder, favorite, hidden }: Conversation) => ({
  ...(folder === null ? {} : { folder }),
  ...(favorite ? { favorite } : {}),
  ...(hidden ? { hidden } : {}),
})

/**
 * The changes to the person's index stream a conversation leads to, from what it was `before`, if
 * anything. An agent is an `agent:` entry, a channel a `channel:` entry and a
 * conversation without agent a `conversation:` entry, which giving it an agent replaces. A seat,
 * the journal an agent keeps of a channel, is a `seat:` entry that only says where that journal is
 * now. A conversation given to another owner leaves its former owner's index. The webhook
 * address stays out: the index is read by every client of the person. A conversation in the trash
 * keeps its entry, which names when it went in.
 */
export function indexChanges(
  conversation: Conversation,
  before?: Conversation,
): { stream: string; change: ChangeInput }[] {
  const stream = indexStream(conversation.owner)
  if (conversation.agent === 'seat')
    return [
      {
        stream,
        change: {
          key: indexKey(conversation),
          value: {
            id: conversation.id,
            journal: currentJournal(conversation),
            ...(conversation.earlier.length === 0
              ? {}
              : { earlier: conversation.earlier.map((n) => journalId(conversation.id, n)) }),
          },
        },
      },
    ]
  const shared = {
    ...arranged(conversation),
    id: conversation.id,
    organizationId: conversation.organizationId,
    model: conversation.model,
    // Absent when the level is left to the provider, as in the entries written before ADR 0065.
    ...(conversation.reasoning === null ? {} : { reasoning: conversation.reasoning }),
    stopped: conversation.stopped,
    journal: currentJournal(conversation),
    // Absent when the thread holds nothing more, as in the entries written before threads.
    ...(conversation.earlier.length === 0
      ? {}
      : { earlier: conversation.earlier.map((n) => journalId(conversation.id, n)) }),
    ...(conversation.branches.length === 0 ? {} : { branches: conversation.branches as Json }),
    createdAt: conversation.createdAt.toISOString(),
  }
  const deletedAt = conversation.deletedAt?.toISOString() ?? null
  const { place } = conversation
  const look = lookView(conversation.look)
  const value: Json =
    conversation.agent === null
      ? {
          ...shared,
          title: conversation.title,
          deletedAt,
          ...(place?.kind === 'house' ? { house: true } : {}),
          ...(place?.kind === 'newcomer' ? { newcomer: { made: place.made } } : {}),
        }
      : place?.kind === 'channel'
        ? {
            ...shared,
            title: conversation.title,
            members: [...place.members],
            between: place.between,
            held: place.held !== null,
            ...wiconseilOf(place),
            deletedAt,
          }
        : {
            ...shared,
            kind: 'agent',
            name: conversation.title,
            hasWebhook: conversation.webhookToken !== null,
            deletedAt,
            ...(look === null ? {} : { look: look as unknown as Json }),
          }
  const changes: { stream: string; change: ChangeInput }[] = [
    { stream, change: { key: indexKey(conversation), value } },
  ]
  if (
    before !== undefined &&
    (indexKey(before) !== indexKey(conversation) || before.owner !== conversation.owner)
  )
    changes.unshift({
      stream: indexStream(before.owner),
      change: { key: indexKey(before), value: null },
    })
  return changes
}

/**
 * The entry of the sheet of a conversation in its person's index (ADR 0102), apart from that of the
 * conversation so that neither is written again when the other changes; none once it is off the
 * wall, or with its conversation in the trash.
 */
export function sheetChange(conversation: Conversation): { stream: string; change: ChangeInput } {
  const shown = conversation.deletedAt === null ? sheetView(conversation.sheet) : null
  const value: IndexSheet | null = shown && { conversationId: conversation.id, sheet: shown }
  return {
    stream: indexStream(conversation.owner),
    change: { key: `${INDEX_SHEET_PREFIX}${conversation.id}`, value },
  }
}

/** The same, for a change of the conversation that may show or take away a sheet it has. */
export const sheetChanges = (conversation: Conversation) =>
  conversation.sheet === null ? [] : [sheetChange(conversation)]

export const encodeWake = (wake: Wake): string =>
  JSON.stringify({
    source: wake.source,
    input: wake.input,
    ...(wake.rewrite === undefined ? {} : { rewrite: wake.rewrite }),
  })

export const toQueuedWake = (row: {
  agentId: string
  seq: number
  key: string | null
  wake: string
  queuedAt: Date
}): QueuedWake => {
  const wake = JSON.parse(row.wake) as Pick<Wake, 'source' | 'input' | 'rewrite'>
  return {
    ...wake,
    ...(row.key === null ? {} : { key: row.key }),
    seq: row.seq,
    agentId: row.agentId,
    queuedAt: row.queuedAt,
  }
}

export const toTimer = (row: {
  agentId: string
  id: string
  setBy: string
  askedBy: string | null
  note: string
  nextAt: Date
  everyMs: number | null
  movedFrom: Date | null
}): Timer => ({
  agentId: row.agentId,
  id: row.id,
  setBy: row.setBy as Timer['setBy'],
  askedBy: row.askedBy,
  note: row.note,
  nextAt: row.nextAt,
  everyMs: row.everyMs,
  movedFrom: row.movedFrom,
})

/**
 * The change a timer leads to in the index stream of its conversation's person (ADR 0011): its
 * `timer:` entry while it is `planned`, none once it fired for the last time or was cancelled. The
 * deadline of a call is Wica's own, and nothing the agent planned, so it has no entry.
 */
export function timerChange(
  timer: Timer,
  { owner, place }: { readonly owner: string; readonly place: string | null },
  planned: boolean,
): { stream: string; change: ChangeInput } | null {
  if (timer.id === DEADLINE_TIMER) return null
  const seat = place === null ? null : (JSON.parse(place) as Place)
  const value: IndexTimer = {
    id: timer.id,
    agentId: seat?.kind === 'seat' ? seat.agent : timer.agentId,
    conversationId: timer.agentId,
    ...(seat?.kind === 'seat' ? { channelId: seat.channel } : {}),
    note: timer.note,
    nextAt: timer.nextAt.toISOString(),
    everyMs: timer.everyMs,
    ...(timer.movedFrom === null ? {} : { movedFrom: timer.movedFrom.toISOString() }),
  }
  return {
    stream: indexStream(owner),
    change: {
      key: `${INDEX_TIMER_PREFIX}${timer.agentId}/${timer.id}`,
      value: planned ? value : null,
    },
  }
}

/** The changes that take the entries of `timers` out of the index, as their conversations go. */
export const timersErased = (
  timers: readonly (Parameters<typeof toTimer>[0] & { readonly cancelledAt: Date | null })[],
  erased: readonly Conversation[],
) =>
  timers.flatMap((row) => {
    const of = erased.find(({ id }) => id === row.agentId)
    if (of === undefined || row.cancelledAt !== null) return []
    const entry = timerChange(toTimer(row), { owner: of.owner, place: null }, false)
    return entry === null ? [] : [entry]
  })

type CheckRow = Omit<Check, 'trust' | 'last' | 'run'> & {
  readonly trust: string
  readonly last: string | null
  readonly run: string | null
}

/** The JSON of a value with its date `at` as text. */
const dated = (text: string | null) => {
  if (text === null) return null
  const value = JSON.parse(text) as { at: string }
  return { ...value, at: new Date(value.at) }
}

export const toCheck = (row: CheckRow): Check => ({
  id: row.id,
  agentId: row.agentId,
  note: row.note,
  script: row.script,
  everyMs: row.everyMs,
  nextAt: row.nextAt,
  trust: row.trust === 'untrusted' ? 'untrusted' : 'known',
  askedBy: row.askedBy,
  remembered: row.remembered,
  failures: row.failures,
  last: dated(row.last) as CheckAnswer | null,
  run: dated(row.run) as CheckRun | null,
  version: row.version,
  createdAt: row.createdAt,
})

/** The columns a change of a check sets, its version aside. */
export const checkColumns = ({ last, run, ...change }: CheckChange) => ({
  ...change,
  ...(last === undefined ? {} : { last: last && JSON.stringify(last) }),
  ...(run === undefined ? {} : { run: run && JSON.stringify(run) }),
})

export const checkRow = ({ last, run, ...check }: Check): CheckRow => ({
  ...check,
  last: last && JSON.stringify(last),
  run: run && JSON.stringify(run),
})

/**
 * The entry of a check in the index of its agent's person: that it is there and whether it waits,
 * which changes seldom, and not its answers, which would make the index grow at every run.
 */
export function checkChange(
  check: Check,
  { owner, place }: { readonly owner: string; readonly place: string | null },
  there: boolean,
): { stream: string; change: ChangeInput } {
  const seat = place === null ? null : (JSON.parse(place) as Place)
  const value: IndexCheck = {
    id: check.id,
    agentId: seat?.kind === 'seat' ? seat.agent : check.agentId,
    conversationId: check.agentId,
    ...(seat?.kind === 'seat' ? { channelId: seat.channel } : {}),
    note: check.note,
    everyMs: check.everyMs,
    state: stateOf(check),
  }
  return {
    stream: indexStream(owner),
    change: {
      key: `${INDEX_CHECK_PREFIX}${check.agentId}/${check.id}`,
      value: there ? value : null,
    },
  }
}

const stateOf = ({ run, nextAt }: Pick<Check, 'run' | 'nextAt'>): IndexCheck['state'] =>
  run?.state === 'waiting' && nextAt === null
    ? 'waiting'
    : run === null && nextAt === null
      ? 'stopped'
      : 'watching'

/** Whether the entry of a check in the index is another after a change of it. */
export const entryChanged = (before: Check, after: Check) => stateOf(before) !== stateOf(after)

/** The changes that take the entries of `checks` out of the index, as their conversations go. */
export const checksErased = (
  checks: readonly (Parameters<typeof toCheck>[0] & { readonly cancelledAt: Date | null })[],
  erased: readonly Conversation[],
) =>
  checks.flatMap((row) => {
    const of = erased.find(({ id }) => id === row.agentId)
    return of === undefined || row.cancelledAt !== null
      ? []
      : [checkChange(toCheck(row), { owner: of.owner, place: null }, false)]
  })

export const NO_SETTINGS: NotificationSettings = { targets: [], quietHours: null }

export const toSettings = (text: string | null | undefined): NotificationSettings =>
  text ? (JSON.parse(text) as NotificationSettings) : NO_SETTINGS

type NotificationRow = {
  id: string
  personId: string
  agentId: string
  title: string
  text: string
  urgency: string
  about: string
  who: string
  path: string
  until: Date
  sentAt: Date | null
}

export const toKept = (row: NotificationRow): KeptNotification => ({
  ...row,
  urgency: row.urgency as Urgency,
  about: JSON.parse(row.about) as KeptNotification['about'],
  who: JSON.parse(row.who) as KeptNotification['who'],
})

export const keptRow = (kept: KeptNotification): NotificationRow => ({
  ...kept,
  about: JSON.stringify(kept.about),
  who: JSON.stringify(kept.who),
})

/** A word as a `LIKE` pattern, with the pattern's own characters escaped by `\`. */
export const likePattern = (word: string): string => `%${word.replace(/[\\%_]/gu, '\\$&')}%`
