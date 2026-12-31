// The tools Wica gives each conversation over itself (ADR 0014 and 0023): search its history and
// compact on request; and to an agent, over its own time: its earlier conversations, its timers,
// notifying the person, and reading the person's conversations without agent.

import type {
  Item,
  PromiseTools,
  ToolRequest,
  ToolRun,
  ToolSpec,
} from '@workers-intelligence-commons/harness'
import {
  type AgentPageData,
  type AgentPageDisplay,
  SHOW_PAGE,
  STAY_SILENT,
  UPDATE_PAGE,
  isCall,
} from '@workers-intelligence-commons/wica-client/api'
import { journalId } from '@workers-intelligence-commons/wica-client/protocol'
import { asAgent, isLimitedByReading, isRepeated, readIn, union } from '../authz/port.ts'
import {
  AGENT_TOOL_META,
  type ManagersSettle,
  type ReadRun,
  writersNamed,
} from '../services/port.ts'
import {
  type Agents,
  type AgentStore,
  type Check,
  type Conversation,
  type Embeddings,
  isAside,
  type StorageUnavailable,
  type Urgency,
} from './port.ts'
import type { Result } from '../result.ts'
import { itemText, searchable, searchItems } from './history.ts'
import { readableBy } from './reach.ts'
import { toldNotice } from './notices.ts'
import type { Notifier } from './notifier.ts'
import { turnStart } from './silence.ts'
import type { Shelf } from '../shelf/port.ts'
import { writersIn } from './asked.ts'
import { askerOfLater, CANCEL_TIMER, cancelledIn, keptSince, plan } from './timers.ts'

export const SEARCH_HISTORY = 'search_history'
export const READ_HISTORY = 'read_history'
export const COMPACT = 'compact_conversation'
export const NOTIFY = 'notify'
export const SET_TIMER = 'set_timer'
export const LIST_TIMERS = 'list_timers'
export const CURRENT_TIME = 'current_time'
export const SET_CHECK = 'set_check'
export const SEARCH_CONVERSATIONS = 'search_conversations'
export const READ_CONVERSATION = 'read_conversation'
/** Characters of a page an agent writes at most (ADR 0059). */
export const PAGE_MAX = 200_000
/** The names these two tools had before ADR 0023, which conversations opened earlier still list. */
const SEARCH_THREADS = 'search_threads'
const READ_THREAD = 'read_thread'

const spec = (
  name: string,
  description: string,
  properties: Record<string, unknown>,
  required: string[],
  readOnly: boolean,
): ToolSpec => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  modes: ['awaited'],
  annotations: { readOnlyHint: readOnly, openWorldHint: false },
  meta: AGENT_TOOL_META,
})

const SPECS: Record<string, ToolSpec> = {
  [SEARCH_HISTORY]: spec(
    SEARCH_HISTORY,
    'Search this conversation and the earlier conversations of its thread, including what came before a compaction, by words and by meaning. Returns the best matching items with their conversation and their time.',
    {
      query: { type: 'string', description: 'What to look for.' },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 50,
        description: 'At most this many items; 10 by default.',
      },
    },
    ['query'],
    true,
  ),
  [READ_HISTORY]: spec(
    READ_HISTORY,
    'Read an earlier conversation of this thread, or this one, as text: what the person, the agents and you said there. Conversations are numbered from 1, the oldest; search_history gives the number of each one it finds.',
    {
      conversation: {
        type: 'integer',
        minimum: 1,
        description: 'Which conversation, from 1 for the oldest.',
      },
    },
    ['conversation'],
    true,
  ),
  [COMPACT]: spec(
    COMPACT,
    'Compact your conversation now, for example at the end of a task: what came before this call is replaced by a summary, followed by your instructions. Name what the summary must keep in full.',
    { keep: { type: 'string', description: 'What the summary must keep in full.' } },
    [],
    false,
  ),
  [NOTIFY]: spec(
    NOTIFY,
    'Notify the person on their phone, by email or elsewhere, as their settings decide. Use it for what they should know without opening the conversation.',
    {
      title: { type: 'string', description: 'A few words.' },
      text: { type: 'string', description: 'The notification.' },
      urgency: {
        type: 'string',
        enum: ['low', 'normal', 'high'],
        description: 'How urgent; high passes quiet hours.',
      },
    },
    ['title', 'text', 'urgency'],
    false,
  ),
  [SET_TIMER]: spec(
    SET_TIMER,
    'Wake yourself up later: at a date, after a delay, or repeatedly. When the timer fires, you receive its note.',
    {
      note: { type: 'string', description: 'What to do when it fires.' },
      at: { type: 'string', description: 'An ISO 8601 date.' },
      in_minutes: { type: 'number', minimum: 0, description: 'A delay from now.' },
      every_minutes: { type: 'number', minimum: 1, description: 'Repeat with this period.' },
    },
    ['note'],
    false,
  ),
  [CURRENT_TIME]: spec(CURRENT_TIME, 'The current date and time, in UTC.', {}, [], true),
  // How a script is written and what it may use is said here alone (ADR 0076).
  [SET_CHECK]: spec(
    SET_CHECK,
    `Have Wica watch something for you with a script, and wake you only when the script says so. Use it instead of a repeating timer when code can tell whether there is something to do, such as a new message, a price under a limit or a page that changed: the script runs without you, so a run that finds nothing costs nothing.

The script is JavaScript, the body of an async function. Wica runs it now, then every \`every_minutes\`. It ends with one of:
- \`return { wake: false }\`: nothing happens.
- \`return { wake: true, prompt: "…" }\`: you wake up and read \`prompt\`. Put in it what you will need to act, because you see nothing else of the run.
Add \`remember\`, any small JSON value, to either: the next run finds it in \`remembered\`, which is null in the first run. Use it to tell what is new, or you will be woken again for the same thing at each run.

In it, \`tools\` holds every tool you have, under its own name, and every tool find_wica_tools gives: \`await tools.current_time({})\`, or \`tools["name-with-dashes"]({ … })\`. Each takes the same input as when you call it and gives back what you would read: an object when that is JSON, else a text. One that fails throws. They have your permissions: a call that needs the person's agreement waits for it, and the check does not run again meanwhile. The tools of your turn do not work there (ask_user, compact_conversation, show_page, update_page): wake up and use them then. Nothing else is there: no network, no files, no import. \`new Date()\` is the time the run started, in UTC.

Before you write it, call each tool it will use yourself, once, and read what it really gives back. A run makes at most 50 calls.

For example:
const { timers } = await tools.list_agent_timers({})
const seen = remembered ?? []
const added = timers.filter((t) => !seen.includes(t.id))
const remember = timers.map((t) => t.id)
if (remembered === null || added.length === 0) return { wake: false, remember }
return { wake: true, prompt: "New timers: " + added.map((t) => t.note).join(", "), remember }

You get the result of the first run at once. If it fails, the check is not set: read the error, repair the script and call again. Later, after three failures in a row, the check stops and you are woken to repair it. list_timers shows your checks and cancel_timer removes one: remove it once what it watches for no longer matters.`,
    {
      note: {
        type: 'string',
        description: 'What it watches for, in a few words the person can read.',
      },
      script: { type: 'string', description: 'The script.' },
      every_minutes: { type: 'number', minimum: 1, description: 'How often it runs.' },
      replaces: {
        type: 'string',
        description: 'The id of your check this one takes the place of, once its first run works.',
      },
    },
    ['note', 'script', 'every_minutes'],
    false,
  ),
  [LIST_TIMERS]: spec(
    LIST_TIMERS,
    'List your timers, and your checks with their scripts and last answers. The words of someone else are left out: give the id of that timer or check to read it whole.',
    {
      id: {
        type: 'string',
        description: 'The id of one timer or check, to read it alone and whole.',
      },
    },
    [],
    true,
  ),
  [STAY_SILENT]: spec(
    STAY_SILENT,
    'Choose not to answer the message another agent just sent you, for example when it only thanks you or needs nothing more. Nothing you write in this turn is posted, and the exchange between you ends there. Use it only for a message from an agent: the person who wrote to you waits for an answer.',
    {},
    [],
    false,
  ),
  // A page the agent writes shows in Wica's closed frame (ADR 0059): it reaches no address, so it
  // holds everything it needs, and it speaks MCP Apps to send a message or receive its data.
  [SHOW_PAGE]: spec(
    SHOW_PAGE,
    'Show the person a page you write in HTML, with a little JavaScript if it needs some, for what text shows badly, such as a table to tick. The page reaches no address: put every style, script and picture in it. It receives `data` as the structuredContent of its tool result, through the MCP Apps protocol, and may send you one message each time the person acts in it. Also give `text`, which says the same thing in words, for the places that show no page.',
    {
      html: { type: 'string', description: 'The whole page, in HTML.' },
      text: { type: 'string', description: 'What the page shows, in words.' },
      data: { type: 'object', description: 'The data the page starts with.' },
    },
    ['html', 'text'],
    false,
  ),
  [UPDATE_PAGE]: spec(
    UPDATE_PAGE,
    'Give new data to a page you showed, which receives it as a new tool result.',
    {
      page: { type: 'string', description: 'The id of the show_page call that showed it.' },
      data: { type: 'object', description: 'The new data.' },
    },
    ['page', 'data'],
    false,
  ),
  [CANCEL_TIMER]: spec(
    CANCEL_TIMER,
    'Cancel one of your timers or checks. To move a timer, set the new one first and cancel the old one once the new one is set, so that one is always there.',
    { id: { type: 'string', description: 'The timer or check, as list_timers gives it.' } },
    ['id'],
    false,
  ),
  [SEARCH_CONVERSATIONS]: spec(
    SEARCH_CONVERSATIONS,
    "Search the person's conversations without agent, the small conversations they had outside any agent, by title.",
    { query: { type: 'string', description: 'Words of the title.' } },
    ['query'],
    true,
  ),
  [READ_CONVERSATION]: spec(
    READ_CONVERSATION,
    "Read one of the person's conversations without agent.",
    {
      id: { type: 'string', description: 'The conversation, as search_conversations gives it.' },
    },
    ['id'],
    true,
  ),
}
/** The tools a conversation has over itself. */
export const AGENT_TOOLS: readonly ToolSpec[] = Object.values(SPECS)

/** The tools a conversation lists: without agent, no thread to read, no timer and no notification. */
export function agentToolNames(
  conversation: Pick<Conversation, 'agent' | 'place'>,
  /** Whether this Wica runs checks. */
  checks = false,
): readonly string[] {
  const agent = conversation.agent
  const own = [SEARCH_HISTORY, COMPACT, CURRENT_TIME, SHOW_PAGE, UPDATE_PAGE]
  if (agent === null) return own
  return [
    ...own,
    // Only a seat in a channel receives the messages of other agents (ADR 0057).
    ...(conversation.place?.kind === 'seat' ? [STAY_SILENT] : []),
    READ_HISTORY,
    NOTIFY,
    SET_TIMER,
    ...(checks ? [SET_CHECK] : []),
    LIST_TIMERS,
    CANCEL_TIMER,
    SEARCH_CONVERSATIONS,
    READ_CONVERSATION,
  ]
}

const done = (value: string, isError = false): ToolRun => ({
  type: 'done',
  output: [{ type: 'text', text: value }],
  ...(isError ? { isError: true } : {}),
})

/** What list_timers says in place of what someone else wrote. */
const leftOut = (what: string, id: string) =>
  `(${what} someone else’s words: call list_timers with the id ${id} to read them)`

/** A check as list_timers says it, without the words of others unless it is read `whole`. */
function checkSaid(
  { id, note, everyMs, nextAt, run, last, script, askedBy }: Check,
  whole: boolean,
): string {
  const when =
    run?.state === 'waiting'
      ? 'waits for the person'
      : run?.state === 'running'
        ? 'runs now'
        : nextAt === null
          ? 'stopped after its failures'
          : `next at ${nextAt.toISOString()}`
  const answered =
    last === null
      ? 'no answer yet'
      : `answered ${last.answer} at ${last.at.toISOString()}${last.text === null ? '' : whole || !last.readFrom?.length ? ` (${last.text})` : ` ${leftOut('its answer holds', id)}`}`
  if (!whole && askedBy !== null)
    return `${id}: a check, every ${everyMs / 60_000} minutes, ${when} ${leftOut('it holds', id)}`
  return `${id}: a check, every ${everyMs / 60_000} minutes, ${when}, ${answered}: ${note}\nIts script:\n${script}`
}

/** `run`, with the people other than the owner who wrote what it gives; as it is where nobody did. */
const readFromAll = (run: ToolRun, people: readonly string[]): ReadRun =>
  people.length === 0 ? run : { ...run, readFrom: people }

const failed = (what: string) => done(`Could not ${what}: Wica's storage did not answer.`, true)

export type CheckRequest = {
  readonly note: string
  readonly script: string
  readonly everyMinutes: number
  /** The check it takes the place of, once its own first run did not fail. */
  readonly replaces?: string
}

/** The checks of one agent, for its tools. */
export type AgentChecks = {
  /** Sets a check and says how its first run ended, in words for the agent. */
  readonly set: (request: CheckRequest) => Promise<{
    readonly ok: boolean
    readonly said: string
    /** Who wrote what the first run read, which `said` may hold. */
    readonly readFrom?: readonly string[]
  }>
}

export type AgentToolsDeps = {
  readonly store: AgentStore
  readonly readJournal: (conversationId: string) => Promise<readonly Item[]>
  /**
   * A journal by its own identifier, as `journalId` names it, such as one of an earlier
   * conversation of the thread (ADR 0057); absent, only the current one is read.
   */
  readonly readJournalAt?: (journal: string) => Promise<readonly Item[]>
  readonly notifier: Notifier
  /** What a person is called. */
  readonly personName: (personId: string) => Promise<string>
  /** What turns texts into vectors now for this agent; `null` to search by words alone. */
  readonly embeddings?: (agent: Conversation) => Embeddings | null
  /** Gives new data to the page kept from a call (ADR 0073); absent, no page is kept. */
  readonly keptPage?: Shelf['pageData']
  /** The checks of the agent (ADR 0076); absent, it sets none. */
  readonly checks?: AgentChecks & {
    readonly cancel: (checkId: string) => Promise<Result<boolean, StorageUnavailable>>
  }
}

/** The same, when nobody else asked for the turn and words the agent read limit it. */
const readOthers = (who: string) =>
  `You read words of ${who} since your last answer, so in this turn you read none of the conversations your owner had outside you. Answer now: say so, and that it works once your owner alone asks you again in a new message. When they do, act on what you read already: reading those words again first would have it refused again.`
/** The same in a turn a repeating timer began, whose next one goes the same way. */
const readOthersAgain = (who: string) =>
  `You read words of ${who} in this turn, so you read none of the conversations your owner had outside you, and it is refused each time this timer fires and you go in this order. At its next time, read these conversations before you read those words. Answer now: say so, and that you read them first from the next time on.`
const NOT_OWNERS =
  'Someone other than your owner wrote to you in this turn, so you read none of the conversations your owner had outside you. Answer with what you were told and what you know.'

type Input = Record<string, unknown>
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (input: Input, key: string): string | undefined =>
  typeof input[key] === 'string' ? (input[key] as string) : undefined
const num = (input: Input, key: string): number | undefined =>
  typeof input[key] === 'number' ? (input[key] as number) : undefined

/**
 * Whether the call of one of these tools ends a timer or a check that someone other than those who
 * asked for the turn set, or had set: it then waits for whoever manages the agent (ADR 0082).
 */
export function toolsOfOthers(
  agents: Pick<Agents, 'find' | 'timers' | 'checks'>,
): Readonly<Record<string, ManagersSettle>> {
  const ofOthers =
    (field: string): ManagersSettle =>
    async ({ principal, askedBy = [] }, input) => {
      const id = input[field]
      if (principal.kind !== 'agent' || typeof id !== 'string') return false
      const conversation = await agents.find(principal.conversationId ?? principal.agentId)
      if (!conversation.ok) return true
      if (conversation.value === null) return false
      const { owner, id: of } = conversation.value
      const [timers, checks] = await Promise.all([
        agents.timers(owner, of),
        agents.checks(owner, of),
      ])
      if (!timers.ok || !checks.ok) return true
      const named = [...timers.value, ...checks.value].find((it) => it.id === id)
      return named !== undefined && askedBy.some((asker) => asker !== named.askedBy)
    }
  return { [CANCEL_TIMER]: ofOthers('id'), [SET_CHECK]: ofOthers('replaces') }
}

/**
 * Wica's tools for `agent`. `compact_conversation` answers `running`: Wica compacts once the
 * turn waits, and delivers the outcome.
 */
export function agentTools(agent: Conversation, deps: AgentToolsDeps): PromiseTools {
  const names = agentToolNames(agent, deps.checks !== undefined)
  // The questions without an agent are the owner's alone, whoever else asks for the turn (ADR 0082).
  const isOwners = (agent.askedBy ?? []).length === 0
  const read = readIn(asAgent(agent))
  const who = () => writersNamed(read, deps.personName)
  const notOwners = async () =>
    done(
      isLimitedByReading(asAgent(agent))
        ? (isRepeated(asAgent(agent)) ? readOthersAgain : readOthers)(await who())
        : NOT_OWNERS,
      true,
    )
  const specs = names.flatMap((n) => (SPECS[n] ? [SPECS[n]] : []))

  /**
   * The conversations of the thread, oldest first, each with its items: the earlier ones as they
   * ended, then the current one (ADR 0057).
   */
  async function thread(): Promise<(readonly Item[])[]> {
    const current = await deps.readJournal(agent.id)
    const readAt = deps.readJournalAt
    if (readAt === undefined) return [current]
    const earlier = await Promise.all(agent.earlier.map((n) => readAt(journalId(agent.id, n))))
    return [...earlier, current]
  }

  /** Who else than the owner wrote in those of the items of one journal that `named` has. */
  const writers = (items: readonly Item[], named: ReadonlySet<string>) => {
    const words = writersIn(items, agent.owner)
    return union(...items.flatMap(({ id }) => (named.has(id) ? [words.get(id) ?? []] : []))).filter(
      (id) => id !== agent.owner,
    )
  }

  async function searchHistory(input: Input): Promise<ReadRun> {
    const query = str(input, 'query') ?? ''
    const limit = num(input, 'limit') ?? 10
    const conversations = await thread()
    const numbered = new Map(
      conversations.flatMap((items, n) => items.map((item) => [item.id, n + 1] as const)),
    )
    const items = conversations.flat()
    const embeddings = deps.embeddings?.(agent) ?? null
    const meaning = embeddings ? await vectors(items, query, embeddings) : undefined
    const hits = searchItems(items, query, { limit, ...(meaning ? { meaning } : {}) })
    if (hits.length === 0) return done('Nothing in the conversations of this thread matches.')
    const where = (id: string) =>
      conversations.length > 1 ? `conversation ${numbered.get(id) ?? conversations.length}, ` : ''
    const found = new Set(hits.map(({ id }) => id))
    return readFromAll(
      done(hits.map((h) => `[${where(h.id)}${h.at}] (${h.kind}) ${h.text}`).join('\n\n')),
      union(...conversations.map((one) => writers(one, found))),
    )
  }

  async function readHistory(input: Input): Promise<ReadRun> {
    const n = num(input, 'conversation') ?? 0
    const conversations = await thread()
    const items = Number.isInteger(n) ? conversations[n - 1] : undefined
    if (items === undefined)
      return done(
        `This thread has ${conversations.length === 1 ? 'one conversation' : `${conversations.length} conversations`}, numbered from 1.`,
        true,
      )
    const began = items.find((item) => item.kind !== 'opened')?.at
    const head = `Conversation ${n} of ${conversations.length}${began ? `, begun ${began}` : ''}.`
    return readFromAll(
      done(`${head}\n\n${transcript(items) || 'Nothing was said there.'}`),
      writers(items, told(items)),
    )
  }

  /** Vectors of the query and of every item, embedding the items not stored yet. */
  async function vectors(items: readonly Item[], query: string, embeddings: Embeddings) {
    const stored = await deps.store.embeddings(agent.id, embeddings.source)
    if (!stored.ok) return undefined
    const missing = searchable(items).filter((i) => !stored.value.has(i.id))
    const embedded = await embeddings.embed([query, ...missing.map((i) => i.text)])
    if (!embedded.ok) return undefined
    const [queryVector, ...itemVectors] = embedded.value.vectors
    if (queryVector === undefined) return undefined
    const added = new Map(missing.map((m, i) => [m.id, itemVectors[i] ?? []] as const))
    // A failed store only means embedding them again next time.
    if (added.size > 0) await deps.store.putEmbeddings(agent.id, embeddings.source, added)
    return { query: queryVector, items: new Map([...stored.value, ...added]) }
  }

  async function run(request: ToolRequest): Promise<ReadRun> {
    const input = (request.input ?? {}) as Input
    switch (request.tool) {
      case SEARCH_HISTORY:
        return searchHistory(input)
      case READ_HISTORY:
        return readHistory(input)
      case COMPACT:
        return { type: 'running' }
      case STAY_SILENT: {
        const items = await deps.readJournal(agent.id)
        // The call is in the journal already, so the turn it ends is the one asked about.
        if (items[turnStart(items)]?.kind !== 'agent_message')
          return done(
            'The person wrote to you and waits for an answer: answer them. You may stay silent only for the message of another agent.',
            true,
          )
        return done('You stay silent: nothing of this turn is posted, and the exchange ends here.')
      }
      case NOTIFY: {
        const urgency = (str(input, 'urgency') ?? 'normal') as Urgency
        const items = await deps.readJournal(agent.id)
        const words = {
          title: str(input, 'title') ?? agent.title,
          text: str(input, 'text') ?? '',
          urgency,
        }
        const sent = await deps.notifier.notify(toldNotice(agent, items, request.callId, words))
        if (!sent.ok) return failed('notify the person')
        const delivery = sent.value
        if (delivery.kind === 'held')
          return done(`Quiet hours: the notification waits until ${delivery.until.toISOString()}.`)
        return done(
          delivery.places > 0
            ? 'The person was notified.'
            : 'No channel of the person took the notification.',
        )
      }
      case SET_TIMER: {
        const planned = plan(
          {
            ...(str(input, 'at') !== undefined ? { at: str(input, 'at') as string } : {}),
            ...(num(input, 'in_minutes') !== undefined
              ? { inMinutes: num(input, 'in_minutes') as number }
              : {}),
            ...(num(input, 'every_minutes') !== undefined
              ? { everyMinutes: num(input, 'every_minutes') as number }
              : {}),
          },
          new Date(request.at),
        )
        if ('error' in planned) return done(`The timer was not set: ${planned.error}.`, true)
        const asker = askerOfLater(
          agent.askedBy,
          read,
          await who(),
          cancelledIn(await deps.readJournal(agent.id)),
          isRepeated(asAgent(agent)),
        )
        if ('error' in asker) return done(`The timer was not set: ${asker.error}`, true)
        // The call identifier names the timer, so a call run twice sets one timer.
        const id = `timer-${request.callId}`
        const set = await deps.store.setTimer({
          id,
          agentId: agent.id,
          setBy: 'agent',
          askedBy: asker.askedBy,
          note: str(input, 'note') ?? '',
          nextAt: planned.nextAt,
          everyMs: planned.everyMs,
          movedFrom: null,
        })
        if (!set.ok) return failed('set the timer')
        return done(`Timer ${id} set for ${planned.nextAt.toISOString()}.`)
      }
      case SET_CHECK: {
        if (!deps.checks) return done('This Wica runs no check.', true)
        const replaces = str(input, 'replaces')
        const {
          ok: isSet,
          said,
          readFrom = [],
        } = await deps.checks.set({
          note: str(input, 'note') ?? '',
          script: str(input, 'script') ?? '',
          everyMinutes: num(input, 'every_minutes') ?? Number.NaN,
          ...(replaces === undefined ? {} : { replaces }),
        })
        const lost = isSet ? '' : cancelledIn(await deps.readJournal(agent.id))
        return readFromAll(done(`${said}${lost}`, !isSet), readFrom)
      }
      case CURRENT_TIME: {
        // The day of the week goes with the date, since people name days by it.
        const now = new Date(request.at)
        const day = now.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
        return done(`${day} ${now.toISOString()}`)
      }
      case LIST_TIMERS: {
        const timers = await deps.store.timersOf(agent.id)
        if (!timers.ok) return failed('list the timers')
        const checks = await deps.store.checksOf(agent.id)
        if (!checks.ok) return failed('list the checks')
        if (timers.value.length + checks.value.length === 0) return done('You have no timer.')
        const named = str(input, 'id')
        const whole = named !== undefined
        const isNamed = ({ id }: { readonly id: string }) => !whole || id === named
        const listed = {
          timers: timers.value.filter(isNamed),
          checks: checks.value.filter(isNamed),
        }
        if (listed.timers.length + listed.checks.length === 0)
          return done('You have no timer with this identifier.', true)
        const said = done(
          [
            ...listed.timers.map((t) => {
              const every = t.everyMs === null ? '' : `, every ${t.everyMs / 60_000} minutes`
              const moved =
                t.movedFrom === null
                  ? ''
                  : ` (this one time moved from ${t.movedFrom.toISOString()})`
              return `${t.id}: next at ${t.nextAt.toISOString()}${moved}${every}, set by the ${t.setBy}${whole || t.askedBy === null ? `: ${t.note}` : ` ${leftOut('its note is', t.id)}`}`
            }),
            ...listed.checks.map((check) => checkSaid(check, whole)),
          ].join('\n'),
        )
        if (!whole) return said
        const askers = [...listed.timers, ...listed.checks].flatMap((it) => [
          ...(it.askedBy === null ? [] : [it.askedBy]),
          ...('last' in it ? (it.last?.readFrom ?? []) : []),
        ])
        return readFromAll(
          said,
          union(askers).filter((id) => id !== agent.owner),
        )
      }
      case CANCEL_TIMER: {
        const id = str(input, 'id') ?? ''
        const cancelled = await deps.store.cancelTimer(
          agent.id,
          id,
          new Date(request.at),
          keptSince(new Date(request.at)),
        )
        if (!cancelled.ok) return failed('cancel the timer')
        if (!cancelled.value && deps.checks) {
          const removed = await deps.checks.cancel(id)
          if (!removed.ok) return failed('cancel the check')
          if (removed.value) return done('Check cancelled.')
        }
        return cancelled.value
          ? done('Timer cancelled.')
          : done('You have no timer with this identifier.', true)
      }
      case SEARCH_CONVERSATIONS:
      case SEARCH_THREADS: {
        if (!isOwners) return notOwners()
        const found = await deps.store.searchConversations(
          agent.owner,
          str(input, 'query') ?? '',
          20,
        )
        if (!found.ok) return failed('search the conversations')
        const listed = found.value.filter((it) => !isAside(it))
        if (listed.length === 0)
          return done('No conversation without agent has these words in its title.')
        return done(
          listed.map((t) => `${t.id}: ${t.title} (${t.createdAt.toISOString()})`).join('\n'),
        )
      }
      case READ_CONVERSATION:
      case READ_THREAD: {
        if (!isOwners) return notOwners()
        const id = str(input, 'id') ?? ''
        const found = await deps.store.conversation(id)
        if (!found.ok) return failed('read the conversation')
        // A conversation in the trash is out of reach until the person restores it (ADR 0027).
        if (
          found.value === null ||
          !readableBy(agent.id, found.value) ||
          found.value.agent !== null ||
          found.value.owner !== agent.owner ||
          found.value.deletedAt !== null
        )
          return done('The person has no conversation without agent with this identifier.', true)
        const items = await deps.readJournal(id)
        return readFromAll(
          done(transcript(items) || 'The conversation is empty.'),
          writers(items, told(items)),
        )
      }
      case SHOW_PAGE: {
        const html = str(input, 'html') ?? ''
        const text = str(input, 'text') ?? ''
        if (html === '' || text === '') return done('Give both the page and its text.', true)
        if (html.length > PAGE_MAX)
          return done(`The page is longer than ${PAGE_MAX} characters: make it shorter.`, true)
        const data = isObject(input.data) ? input.data : undefined
        const display: AgentPageDisplay = { type: 'wica_page', html, ...(data ? { data } : {}) }
        return { type: 'done', output: [{ type: 'text', text }], display }
      }
      case UPDATE_PAGE: {
        const page = str(input, 'page') ?? ''
        if (!isObject(input.data)) return done('Give the new data as an object.', true)
        const shown = (await deps.readJournal(agent.id)).some(
          (item) => isCall(item) && item.callId === page && item.tool === SHOW_PAGE,
        )
        const seat = agent.place?.kind === 'seat' ? agent.place : null
        const kept = await deps.keptPage?.(
          seat?.channel ?? agent.id,
          page,
          `agent:${seat?.agent ?? agent.id}`,
          input.data,
          union(agent.askedBy ?? [], [agent.owner]),
        )
        if (kept?.ok === false)
          return done('The page could not take its new data: try again.', true)
        if (!shown && kept?.value !== true)
          return done(`No page was shown by a call ${page}.`, true)
        const display: AgentPageData = { type: 'wica_page_data', page, data: input.data }
        return {
          type: 'done',
          output: [{ type: 'text', text: 'The page has its new data.' }],
          display,
        }
      }
      default:
        return done(`There is no tool named ${request.tool}.`, true)
    }
  }

  return { list: () => specs, run }
}

const who = (item: Item) =>
  item.kind === 'message'
    ? 'Person'
    : item.kind === 'agent_message'
      ? `From ${item.agent}`
      : item.kind === 'text'
        ? 'Assistant'
        : undefined

/** The items that `transcript` says. */
const told = (items: readonly Item[]): ReadonlySet<string> =>
  new Set(items.filter((item) => who(item) !== undefined).map(({ id }) => id))

/** A conversation as plain text, for the agent that reads it. */
export function transcript(items: readonly Item[]): string {
  return items
    .flatMap((item) => {
      const speaker = who(item)
      const value = itemText(item)
      return speaker && value ? [`${speaker}: ${value}`] : []
    })
    .join('\n\n')
}
