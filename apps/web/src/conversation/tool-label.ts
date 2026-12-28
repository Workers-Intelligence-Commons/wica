// What a tool call shows in a conversation (ADR 0025, 0026): Wica's own tools in words, and an
// outside tool as its Connector or machine, then the tool's own name. A call that ran reads in
// the past ("Searched your conversations"), the call running now in the present, as the live line
// says it ("Searching your conversations"), and every call has the icon of its kind.

import type { IconName } from '@workers-intelligence-commons/icons'
import { GIVE_TASK } from './another.ts'
import { SERVICE_WORDS, type ToolSaid } from './service-words.ts'

/** Wica's own tools, and those of the SDK it runs, by the name the model calls them. */
const OWN: Readonly<Record<string, ToolSaid>> = {
  ...SERVICE_WORDS,
  search_history: {
    done: 'Searched the earlier messages',
    doing: 'Searching the earlier messages',
    icon: 'clock-counter-clockwise',
  },
  compact_conversation: {
    done: 'Shortened the conversation',
    doing: 'Shortening the conversation',
    icon: 'note-pencil',
  },
  list_notes: {
    done: 'Looked through its notes',
    doing: 'Looking through its notes',
    icon: 'notebook',
  },
  search_notes: { done: 'Searched its notes', doing: 'Searching its notes', icon: 'notebook' },
  read_note: { done: 'Read a note', doing: 'Reading a note', icon: 'notebook' },
  save_note: { done: 'Wrote a note', doing: 'Writing a note', icon: 'notebook' },
  edit_note: { done: 'Changed a note', doing: 'Changing a note', icon: 'notebook' },
  move_note: { done: 'Moved a note', doing: 'Moving a note', icon: 'notebook' },
  notify: { done: 'Sent you a notification', doing: 'Sending you a notification', icon: 'bell' },
  set_check: { done: 'Set a check', doing: 'Setting a check', icon: 'calendar-blank' },
  set_timer: { done: 'Set a timer', doing: 'Setting a timer', icon: 'calendar-blank' },
  current_time: {
    done: 'Looked at the time',
    doing: 'Looking at the time',
    icon: 'calendar-blank',
  },
  list_timers: {
    done: 'Looked at its timers',
    doing: 'Looking at its timers',
    icon: 'calendar-blank',
  },
  cancel_timer: { done: 'Cancelled a timer', doing: 'Cancelling a timer', icon: 'calendar-blank' },
  search_conversations: {
    done: 'Searched your conversations',
    doing: 'Searching your conversations',
    icon: 'clock-counter-clockwise',
  },
  search_threads: {
    done: 'Searched your conversations',
    doing: 'Searching your conversations',
    icon: 'clock-counter-clockwise',
  },
  read_conversation: {
    done: 'Read one of your conversations',
    doing: 'Reading one of your conversations',
    icon: 'clock-counter-clockwise',
  },
  read_thread: {
    done: 'Read one of your conversations',
    doing: 'Reading one of your conversations',
    icon: 'clock-counter-clockwise',
  },
  find_wica_tools: {
    done: 'Looked for what it can do in Wica',
    doing: 'Looking for what it can do in Wica',
    icon: 'wrench',
  },
  stay_silent: {
    done: 'Chose not to answer another Wicamarade',
    doing: 'Choosing not to answer another Wicamarade',
    icon: 'hand-palm',
  },
  ask_user: { done: 'Asked you a question', doing: 'Asking you a question', icon: 'question' },
  create_child: {
    done: 'Gave a task to another Wicamarade',
    doing: 'Giving a task to another Wicamarade',
    icon: 'tree-structure',
  },
  stop_conversation: {
    done: 'Stopped another Wicamarade',
    doing: 'Stopping another Wicamarade',
    icon: 'tree-structure',
  },
  send_message: {
    done: 'Sent a message to another Wicamarade',
    doing: 'Sending a message to another Wicamarade',
    icon: 'chat-circle-dots',
  },
  ask: {
    done: 'Asked another Wicamarade',
    doing: 'Asking another Wicamarade',
    icon: 'chat-circle-dots',
  },
  answer: {
    done: 'Answered another Wicamarade',
    doing: 'Answering another Wicamarade',
    icon: 'chat-circle-dots',
  },
  machines__list_machines: {
    done: 'Looked at your machines',
    doing: 'Looking at your machines',
    icon: 'desktop-tower',
  },
  machines__list_machine_tools: {
    done: "Looked at a machine's tools",
    doing: "Looking at a machine's tools",
    icon: 'desktop-tower',
  },
  machines__call_machine_tool: {
    done: 'Used a tool on a machine',
    doing: 'Using a tool on a machine',
    icon: 'desktop-tower',
  },
}

const SEPARATOR = '__'

/** The Connector or machine an outside tool belongs to, `null` for a tool of no Connector. */
export const sourceOf = (
  name: string,
): { readonly source: string; readonly tool: string } | null => {
  const at = name.indexOf(SEPARATOR)
  // A Connector's tool: `<Connector>_<account>__<tool>`.
  return at <= 0 ? null : { source: name.slice(0, at), tool: name.slice(at + SEPARATOR.length) }
}

/** A tool's name as words: `write_note` and `writeNote` read “write note”. */
export const toolWords = (name: string): string =>
  name
    .replaceAll(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .replaceAll(/[_\-.]+/gu, ' ')
    .trim()
    .toLowerCase()

/**
 * A Connector or a server as the person reads it: the name the model calls it by, which is
 * lowercase and joins its words with `_`, as words starting with a capital: `notion_work` reads
 * “Notion work”.
 */
export const sourceWords = (source: string): string => {
  const words = source.replaceAll(/[_\-.]+/gu, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Wica's words for one of its own tools, `undefined` for an outside tool. */
export const ownTool = (name: string): ToolSaid | undefined =>
  Object.hasOwn(OWN, name) ? OWN[name] : undefined

/** The names of Wica's own tools. */
export const OWN_TOOLS: readonly string[] = Object.keys(OWN)

/** A tool as a list names it, whatever it was called with: “Write note”, “Notion › search”. */
export function toolName(name: string): string {
  const own = OWN[name]
  if (own !== undefined) return own.doing
  const outside = sourceOf(name)
  return outside === null
    ? capital(toolWords(name))
    : `${sourceWords(outside.source)} › ${toolWords(outside.tool)}`
}

/** `words` with a capital first letter, as the start of a sentence or a name. */
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

/** The tools that write, change or move a note. */
const NOTE_CHANGES = new Set(['save_note', 'edit_note', 'move_note'])

/**
 * Whose behaviour a call on a note changes: a general note is what a Wicamarade starts every
 * conversation with (ADR 0058), its own or another's. `null` for any other call.
 */
function behaviourOf(name: string, input: unknown): 'it' | 'a Wicamarade' | null {
  if (!NOTE_CHANGES.has(name) || typeof input !== 'object' || input === null) return null
  const { path, to } = input as { readonly path?: unknown; readonly to?: unknown }
  for (const given of [path, to]) {
    if (typeof given !== 'string') continue
    const names = given.split('/').filter((part) => part !== '' && part !== '.')
    if (names.at(-1) !== 'general.md') continue
    if (names.length === 2 && names[0] === 'own') return 'it'
    if (names.length === 3 && names[0] === 'agent') return 'a Wicamarade'
  }
  return null
}

/**
 * Wica's own words for a call, with the name of the Wicamarade it gives a task to, or what a change
 * of a general note does.
 */
const ownWords = (name: string, words: string, input: unknown): string => {
  const whose = behaviourOf(name, input)
  if (whose !== null)
    return `${words.startsWith(OWN[name]?.doing ?? '') ? 'Changing' : 'Changed'} how ${whose} behaves`
  const given = name === GIVE_TASK ? (input as { name?: unknown } | null | undefined)?.name : null
  return typeof given === 'string' && given.trim() !== ''
    ? words.replace('another Wicamarade', () => given.trim())
    : words
}

/** What a call of the tool `name` shows once it ran, with the `input` it was given. */
export function toolLabel(name: string, input?: unknown): string {
  const own = OWN[name]
  if (own !== undefined) return ownWords(name, own.done, input)
  const outside = sourceOf(name)
  return outside === null
    ? `Used “${toolWords(name)}”`
    : `${sourceWords(outside.source)} › ${toolWords(outside.tool)}`
}

/** What the live line says while the tool `name` runs, without the closing ellipsis. */
export function toolDoing(name: string, input?: unknown): string {
  const own = OWN[name]
  if (own !== undefined) return ownWords(name, own.doing, input)
  const outside = sourceOf(name)
  return outside === null
    ? `Using “${capital(toolWords(name))}”`
    : `Using ${sourceWords(outside.source)}`
}

/** What a Wicamarade asks before it calls the tool `name`, which waits for the person. */
export function toolAsk(name: string, input?: unknown): string {
  const outside = sourceOf(name)
  if (OWN[name] !== undefined) return `${toolDoing(name, input)}: allow it?`
  return outside === null
    ? `May it use the tool “${capital(toolWords(name))}”?`
    : `May it use ${sourceWords(outside.source)} to ${toolWords(outside.tool)}?`
}

/** The icon of a call: one per kind of Wica's tools, the plug for a Connector or a machine. */
export const toolIcon = (name: string): IconName =>
  ownTool(name)?.icon ?? (sourceOf(name) === null ? 'wrench' : 'plug')

/** The verbs that start the name of a tool that only reads or searches. */
const READS = new Set([
  'search',
  'find',
  'query',
  'look',
  'read',
  'get',
  'fetch',
  'open',
  'view',
  'list',
])

/** Whether the tool `name` only reads or searches, as its words say. */
export const readsOnly = (name: string): boolean =>
  READS.has(
    toolWords(ownTool(name)?.doing.replace(/ing\b/u, '') ?? sourceOf(name)?.tool ?? name).split(
      ' ',
    )[0] ?? '',
  )
