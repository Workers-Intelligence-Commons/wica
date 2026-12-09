// What a tool call shows in a conversation (ADR 0025, 0026): Wica's own tools in words, and an
// outside tool as its Connector or machine, then the tool's own name. A call that ran reads in
// the past ("Searched your conversations"), the call running now in the present, as the live line
// says it ("Searching your conversations"), and every call has the icon of its kind, under which
// the finished reply gathers the calls of that kind.

import type { IconName } from '@workers-intelligence-commons/icons'

type Own = { readonly done: string; readonly doing: string; readonly icon: IconName }

/** Wica's own tools, and those of the SDK it runs, by the name the model calls them. */
const OWN: Readonly<Record<string, Own>> = {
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
  read_memory: { done: 'Read its memory', doing: 'Reading its memory', icon: 'notebook' },
  write_memory: { done: 'Wrote to its memory', doing: 'Writing to its memory', icon: 'notebook' },
  notify: { done: 'Sent you a notification', doing: 'Sending you a notification', icon: 'bell' },
  set_timer: { done: 'Set a timer', doing: 'Setting a timer', icon: 'calendar-blank' },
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
  ask_user: { done: 'Asked you a question', doing: 'Asking you a question', icon: 'question' },
  create_child: { done: 'Started a Wichild', doing: 'Starting a Wichild', icon: 'tree-structure' },
  stop_conversation: {
    done: 'Stopped a Wichild',
    doing: 'Stopping a Wichild',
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
const sourceOf = (name: string): { readonly source: string; readonly tool: string } | null => {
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

/** `words` with a capital first letter, as the start of a sentence or a name. */
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

/** What a call of the tool `name` shows once it ran. */
export function toolLabel(name: string): string {
  const own = OWN[name]
  if (own !== undefined) return own.done
  const outside = sourceOf(name)
  return outside === null
    ? `Used “${toolWords(name)}”`
    : `${sourceWords(outside.source)} › ${toolWords(outside.tool)}`
}

/** What the live line says while the tool `name` runs, without the closing ellipsis. */
export function toolDoing(name: string): string {
  const own = OWN[name]
  if (own !== undefined) return own.doing
  const outside = sourceOf(name)
  return outside === null
    ? `Using “${capital(toolWords(name))}”`
    : `Using ${sourceWords(outside.source)}`
}

/** What a Wicamarade asks before it calls the tool `name`, which waits for the person. */
export function toolAsk(name: string): string {
  const outside = sourceOf(name)
  if (OWN[name] !== undefined) return `${toolDoing(name)}: allow it?`
  return outside === null
    ? `May it use the tool “${capital(toolWords(name))}”?`
    : `May it use ${sourceWords(outside.source)} to ${toolWords(outside.tool)}?`
}

/** A value of a call's input as text. */
const valueText = (v: unknown): string =>
  typeof v === 'string'
    ? v
    : typeof v === 'boolean'
      ? v
        ? 'yes'
        : 'no'
      : typeof v === 'number'
        ? String(v)
        : Array.isArray(v) && v.every((x) => typeof x === 'string' || typeof x === 'number')
          ? v.join(', ')
          : JSON.stringify(v)

/**
 * What a call would send, as lines a person reads: each field of its input by its name in words,
 * with its value as text. A value that is not text, a number or a yes or no is written compactly.
 */
export function inputLines(
  input: unknown,
): readonly { readonly name: string; readonly value: string }[] {
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    return input === undefined || input === null ? [] : [{ name: 'Sends', value: valueText(input) }]
  return Object.entries(input).map(([key, v]) => ({
    name: capital(toolWords(key)),
    value: valueText(v),
  }))
}

/**
 * The kind a call is gathered under on a finished reply: one per Wica tool's icon, and one per
 * Connector, which all show the plug but say their own name.
 */
export function toolKind(name: string): { readonly key: string; readonly icon: IconName } {
  const own = OWN[name]
  if (own !== undefined) return { key: own.icon, icon: own.icon }
  const outside = sourceOf(name)
  return outside === null
    ? { key: 'wrench', icon: 'wrench' }
    : { key: `connector:${outside.source}`, icon: 'plug' }
}
