// What one step of a Wicamarade's work says, in daily words: the line it shows while closed, what
// came of it, and what was sent and received once it is open. An outside tool is read from its
// name, because its name is all Wica knows of it: a name that starts with a known verb gives a
// sentence, and any other one is named as it is. Pure.

import type { IconName } from '@workers-intelligence-commons/icons'
import type { Part } from '@workers-intelligence-commons/wica-client'
import type { Stopper } from '@workers-intelligence-commons/wica-client/api'
import {
  ownTool,
  readsOnly,
  sourceOf,
  sourceWords,
  toolDoing,
  toolIcon,
  toolLabel,
  toolWords,
} from './tool-label.ts'
import type { Entry } from './view.ts'

type Call = Extract<Entry, { type: 'tool' }>

/** The verbs tools are named with, as the person reads them; `searches` have no object. */
type Verb = {
  readonly icon: IconName
  readonly done: string
  readonly doing: string
  readonly counted: string
}
const verb = (icon: IconName, done: string, doing: string, counted = done.toLowerCase()): Verb => ({
  icon,
  done,
  doing,
  counted,
})
const SEARCH = verb('magnifying-glass', 'Searched', 'Searching')
const READ = verb('file-text', 'Read', 'Reading')
const WRITE = verb('note-pencil', 'Wrote', 'Writing', 'written')
const CREATE = verb('note-pencil', 'Created', 'Creating')
const ADD = verb('note-pencil', 'Added', 'Adding')
const CHANGE = verb('pencil-simple', 'Changed', 'Changing')
const REMOVE = verb('trash', 'Removed', 'Removing')
const SEND = verb('paper-plane-right', 'Sent', 'Sending')
const VERBS: Readonly<Record<string, Verb>> = {
  search: SEARCH,
  find: SEARCH,
  query: SEARCH,
  read: READ,
  get: READ,
  fetch: READ,
  open: READ,
  view: READ,
  list: READ,
  write: WRITE,
  create: CREATE,
  add: ADD,
  update: CHANGE,
  edit: CHANGE,
  rename: CHANGE,
  delete: REMOVE,
  remove: REMOVE,
  send: SEND,
}

/** What is made of words, so that creating one is writing it. */
const WRITTEN = new Set(
  'article block comment doc document draft entry message note page post reply section'.split(' '),
)

/** The fields of an input that say what a call was about, the most telling first. */
const SUBJECTS = ['query', 'q', 'search', 'title', 'subject', 'name', 'path', 'file']
const SUBJECT_MAX = 60

const oneLine = (text: string, max: number) => {
  const line = text.replaceAll(/\s+/gu, ' ').trim()
  return line.length > max ? `${line.slice(0, max).trimEnd()}…` : line
}

function subjectOf(input: unknown): string | null {
  if (input === null || typeof input !== 'object') return null
  const fields = input as Record<string, unknown>
  for (const key of SUBJECTS) {
    const value = fields[key]
    if (typeof value === 'string' && value.trim() !== '') return `“${oneLine(value, SUBJECT_MAX)}”`
  }
  return null
}

/** The verb an outside tool's name starts with, what it acts on and whose tool it is. */
function readName(name: string) {
  const outside = sourceOf(name)
  const [first = '', ...rest] = toolWords(outside?.tool ?? name).split(' ')
  const known = VERBS[first]
  // Creating a page is writing it; creating an event is not.
  const writes = (known === CREATE || known === ADD) && WRITTEN.has(rest.at(-1) ?? '')
  return {
    verb: writes ? WRITE : known,
    noun: rest.join(' '),
    source: outside === null ? null : sourceWords(outside.source),
  }
}

/** Whether the words of a call say it as done: what did not happen is said as what it was doing. */
const saidDone = (call: Pick<Call, 'tool' | 'state'>): boolean =>
  call.state === 'done' ||
  (call.state === 'elsewhere' && ownTool(call.tool) !== undefined) ||
  (call.state === 'error' && readsOnly(call.tool))

/** What a step did, or does while it runs: “Searched Notion for “receipts””. */
export function stepTitle(call: Pick<Call, 'tool' | 'input' | 'state'>): string {
  const running = !saidDone(call)
  const subject = subjectOf(call.input)
  if (ownTool(call.tool) !== undefined) {
    const words = running ? toolDoing(call.tool, call.input) : toolLabel(call.tool, call.input)
    // A task given already says whose it is, by the same field.
    return subject === null || words.includes(subject.slice(1, -1)) ? words : `${words}: ${subject}`
  }
  const { verb: known, source } = readName(call.tool)
  if (known === undefined || (subject === null && (known !== SEARCH || source === null)))
    return running ? toolDoing(call.tool, call.input) : toolLabel(call.tool, call.input)
  const did = running ? known.doing : known.done
  if (source === null) return `${did} ${subject}`
  if (subject === null) return `${did} ${source}`
  return known === SEARCH ? `${did} ${source} for ${subject}` : `${did} ${subject} in ${source}`
}

/** The icon of a step: what it did when its name says it, whose tool it is otherwise. */
export const stepIcon = (tool: string): IconName =>
  (ownTool(tool) === undefined ? readName(tool).verb?.icon : undefined) ?? toolIcon(tool)

/** The things a tool's name may say it acts on that can be counted, one and several. */
const THINGS: ReadonlyMap<string, string> = new Map([
  ...'account album answer article block board bookmark branch calendar card channel chart collection column comment commit contact customer database deal doc document draft email event file folder form group image invoice issue item job label lead link list location message note notification order page payment photo picture playlist post product project question receipt recipe record release reminder repository row section sheet slide song space sprint table tag task team template thread ticket topic track user video view workspace'
    .split(' ')
    .map((one) => [one, `${one}s`] as const),
  ...[
    ['branch', 'branches'],
    ['category', 'categories'],
    ['company', 'companies'],
    ['entry', 'entries'],
    ['person', 'people'],
    ['reply', 'replies'],
    ['repository', 'repositories'],
  ].map(([one, several]) => [one!, several!] as const),
])
/** Other names tools give a thing. */
const ALSO: Readonly<Record<string, string>> = { mail: 'email', repo: 'repository' }
/** A name with one of these says more than what it acts on: `read_file_from_url`. */
const JOINING = /(?:^| )(?:by|from|to|for|of|in|on|with|all|my|and|or|as|into)(?: |$)/u

/** The thing one call of a tool acts on, `null` when its name does not say one that counts. */
function thingOf(noun: string): string | null {
  if (JOINING.test(noun)) return null
  const last = noun.split(' ').at(-1) ?? ''
  const one = ALSO[last] ?? last
  return THINGS.has(one) ? one : null
}

const times = (done: string) => (n: number) => (n === 1 ? done : `${done} ${n} times`)

/** The kind a call is counted under, and what the count reads. */
function countOf(name: string): { readonly kind: string; readonly words: (n: number) => string } {
  const own = ownTool(name)
  if (own !== undefined) {
    if (own.done.startsWith('Searched')) return SEARCHES
    const done = own.done.charAt(0).toLowerCase() + own.done.slice(1)
    return { kind: done, words: times(done) }
  }
  const { verb: known, noun, source } = readName(name)
  if (known === SEARCH) return SEARCHES
  const thing = known === undefined ? null : thingOf(noun)
  if (known === undefined || thing === null) {
    const used = `used ${source ?? `“${toolWords(name)}”`}`
    return { kind: used, words: times(used) }
  }
  return {
    kind: `${known.counted} ${thing}`,
    words: (n) => `${n} ${n === 1 ? thing : THINGS.get(thing)} ${known.counted}`,
  }
}
const SEARCHES = {
  kind: 'searches',
  words: (n: number) => (n === 1 ? '1 search' : `${n} searches`),
}

/** How many kinds of step a closed piece of work names before it counts the others together. */
const KINDS_SHOWN = 3

/** What a piece of work did, in the order each kind first came: “4 searches, 1 note written”. */
export function didWords(tools: readonly string[], answered: number, refused = 0): string {
  const kinds = new Map<string, { readonly words: (n: number) => string; n: number }>()
  for (const tool of tools) {
    const { kind, words } = countOf(tool)
    const known = kinds.get(kind)
    if (known === undefined) kinds.set(kind, { words, n: 1 })
    else known.n += 1
  }
  const all = [...kinds.values()].map(({ words, n }) => ({ text: words(n), n }))
  if (answered > 0)
    all.push({
      text: answered === 1 ? '1 question answered' : `${answered} questions answered`,
      n: answered,
    })
  if (refused > 0)
    all.push({ text: refused === 1 ? '1 step refused' : `${refused} steps refused`, n: refused })
  const rest = all.slice(KINDS_SHOWN).reduce((sum, { n }) => sum + n, 0)
  return [
    ...all.slice(0, KINDS_SHOWN).map(({ text }) => text),
    ...(rest === 0 ? [] : [rest === 1 ? '1 other step' : `${rest} other steps`]),
  ].join(', ')
}

const textOf = (parts: readonly Part[]) =>
  parts
    .flatMap((p) => (p.type === 'text' ? [p.text] : []))
    .join('\n')
    .trim()

const parsed = (text: string): unknown => {
  if (!/^[[{]/u.test(text)) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The list an answer holds, alone or under its one field that is a list. */
function listIn(value: unknown): readonly unknown[] | null {
  if (Array.isArray(value)) return value
  if (value === null || typeof value !== 'object') return null
  const lists = Object.values(value).filter(Array.isArray)
  return lists.length === 1 ? lists[0]! : null
}

const NOTE_MAX = 90

/** What came of a call, in a few words on its line; `undefined` when there is nothing to say. */
export function stepNote(call: Call, several = false): string | undefined {
  const who = several ? 'a person' : 'you'
  if (call.refusedBy === 'person') return `${who} refused it`
  if (call.refusedBy === 'words') return `${who} wrote instead of answering`
  if (call.refusedBy === 'permissions') return 'it is not allowed'
  if (call.state === 'next') return 'waits its turn'
  if (call.state === 'stopped') return `stopped by ${who}`
  if (call.state === 'elsewhere')
    return ownTool(call.tool) === undefined ? 'goes on in the background' : 'no answer yet'
  if (call.output === null) return undefined
  const text = textOf(call.output)
  if (text === '') {
    const others = call.output.length
    return others === 0 ? 'nothing came back' : others === 1 ? '1 file' : `${others} files`
  }
  const value = parsed(text)
  if (value === undefined) return oneLine(text.split('\n')[0]!, NOTE_MAX)
  const list = listIn(value)
  if (list === null) return undefined
  return list.length === 0
    ? 'nothing found'
    : list.length === 1
      ? '1 result'
      : `${list.length} results`
}

/** A duration as a person says it: “8 s”, “2 min”, “1 h 5 min”. */
export function durationWords(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 1) return 'under a second'
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest === 0 ? '' : ` ${rest} min`}`
}

/** The beginning of a thought, on the line of a closed step. */
export const beginning = (text: string) => oneLine(text.replaceAll(/[*_`#>]+/gu, ''), NOTE_MAX)

/**
 * Who stopped a reply, in words; `nameOf` gives the name of the Wicamarade that did, or `null`. In a
 * room of `several` people, Wica does not keep which of them did.
 */
export const stoppedWords = (
  by: Stopper,
  nameOf: (conversationId: string) => string | null,
  several = false,
) =>
  by.kind === 'person'
    ? several
      ? 'Stopped by a person'
      : 'Stopped by you'
    : by.kind === 'access'
      ? 'Stopped, because the access to this Wica ended'
      : `Stopped by ${nameOf(by.agentId) ?? 'another Wicamarade'}`
