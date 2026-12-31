// What a tool call shows in a conversation (ADR 0025, 0026): Wica's own tools in words, and an
// outside tool as its Connector or machine, then the tool's own name. A call that ran reads in
// the past ("Searched your conversations"), the call running now in the present, as the live line
// says it ("Searching your conversations"), and every call has the icon of its kind.

import type { IconName } from '@workers-intelligence-commons/icons'
import { GIVE_TASK } from './another.ts'
import { say } from '../language/i18n.ts'
import { saidIn, SERVICE_WORDS, type ToolSaid } from './service-words.ts'

/** Wica's own tools, and those of the SDK it runs, by the name the model calls them. */
const OWN: Readonly<Record<string, ToolSaid>> = {
  ...SERVICE_WORDS,
  ...saidIn({
    search_history: { icon: 'clock-counter-clockwise', does: 'searches' },
    compact_conversation: { icon: 'note-pencil' },
    list_notes: { icon: 'notebook', does: 'reads' },
    search_notes: { icon: 'notebook', does: 'searches' },
    read_note: { icon: 'notebook', does: 'reads' },
    save_note: { icon: 'notebook' },
    edit_note: { icon: 'notebook' },
    move_note: { icon: 'notebook' },
    notify: { icon: 'bell' },
    set_check: { icon: 'calendar-blank' },
    set_timer: { icon: 'calendar-blank' },
    current_time: { icon: 'calendar-blank', does: 'reads' },
    list_timers: { icon: 'calendar-blank', does: 'reads' },
    cancel_timer: { icon: 'calendar-blank' },
    search_conversations: { icon: 'clock-counter-clockwise', does: 'searches' },
    search_threads: { icon: 'clock-counter-clockwise', does: 'searches' },
    read_conversation: { icon: 'clock-counter-clockwise', does: 'reads' },
    read_thread: { icon: 'clock-counter-clockwise', does: 'reads' },
    find_wica_tools: { icon: 'wrench', does: 'reads' },
    list_functions: { icon: 'wrench', does: 'reads' },
    run_script: { icon: 'wrench' },
    stay_silent: { icon: 'hand-palm' },
    ask_user: { icon: 'question' },
    create_child: { icon: 'tree-structure' },
    stop_conversation: { icon: 'tree-structure' },
    send_message: { icon: 'chat-circle-dots' },
    ask: { icon: 'chat-circle-dots' },
    answer: { icon: 'chat-circle-dots' },
    machines__list_machines: { icon: 'desktop-tower', does: 'reads' },
    machines__list_machine_tools: { icon: 'desktop-tower', does: 'reads' },
    machines__call_machine_tool: { icon: 'desktop-tower' },
  }),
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

/** `name` set in a sentence. */
const quoted = (name: string) => say('common:quoted', { name })

/** `words` with a capital first letter, as the start of a sentence or a name. */
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

/** The tools that write, change or move a note. */
const NOTE_CHANGES = new Set(['save_note', 'edit_note', 'move_note'])

/**
 * Whose behaviour a call on a note changes: a general note is what a Wicamarade starts every
 * conversation with (ADR 0058), its own or another's. `null` for any other call.
 */
function behaviourOf(name: string, input: unknown): 'own' | 'another' | null {
  if (!NOTE_CHANGES.has(name) || typeof input !== 'object' || input === null) return null
  const { path, to } = input as { readonly path?: unknown; readonly to?: unknown }
  for (const given of [path, to]) {
    if (typeof given !== 'string') continue
    const names = given.split('/').filter((part) => part !== '' && part !== '.')
    if (names.at(-1) !== 'general.md') continue
    if (names.length === 2 && names[0] === 'own') return 'own'
    if (names.length === 3 && names[0] === 'agent') return 'another'
  }
  return null
}

/**
 * Wica's own words for a call, with the name of the Wicamarade it gives a task to, or what a change
 * of a general note does.
 */
const ownWords = (name: string, own: ToolSaid, when: 'done' | 'doing', input: unknown): string => {
  const whose = behaviourOf(name, input)
  if (whose !== null)
    return when === 'done'
      ? say(whose === 'own' ? 'steps:changedItself' : 'steps:changedAnother')
      : say(whose === 'own' ? 'steps:changingItself' : 'steps:changingAnother')
  const given = name === GIVE_TASK ? (input as { name?: unknown } | null | undefined)?.name : null
  if (typeof given === 'string' && given.trim() !== '')
    return say(when === 'done' ? 'steps:gaveTaskTo' : 'steps:givingTaskTo', { name: given.trim() })
  return own[when]
}

/** What a call of the tool `name` shows once it ran, with the `input` it was given. */
export function toolLabel(name: string, input?: unknown): string {
  const own = OWN[name]
  if (own !== undefined) return ownWords(name, own, 'done', input)
  const outside = sourceOf(name)
  return outside === null
    ? say('steps:used', { what: quoted(toolWords(name)) })
    : `${sourceWords(outside.source)} › ${toolWords(outside.tool)}`
}

/** What the live line says while the tool `name` runs, without the closing ellipsis. */
export function toolDoing(name: string, input?: unknown): string {
  const own = OWN[name]
  if (own !== undefined) return ownWords(name, own, 'doing', input)
  const outside = sourceOf(name)
  return outside === null
    ? say('steps:using', { what: quoted(capital(toolWords(name))) })
    : say('steps:using', { what: sourceWords(outside.source) })
}

/** What a Wicamarade asks before it calls the tool `name`, which waits for the person. */
export function toolAsk(name: string, input?: unknown): string {
  const outside = sourceOf(name)
  if (OWN[name] !== undefined) return say('steps:allowIt', { doing: toolDoing(name, input) })
  return outside === null
    ? say('steps:mayItUseTheTool', { tool: capital(toolWords(name)) })
    : say('steps:mayItUseTo', {
        source: sourceWords(outside.source),
        action: toolWords(outside.tool),
      })
}

/** The icon of a call: one per kind of Wica's tools, the plug for a Connector or a machine. */
export const toolIcon = (name: string): IconName =>
  ownTool(name)?.icon ?? (sourceOf(name) === null ? 'wrench' : 'plug')

/** The verbs that start the name of a tool that only reads or searches. */
const READS = new Set(['search', 'find', 'query', 'read', 'get', 'fetch', 'open', 'view', 'list'])

/** Whether the tool `name` only reads or searches, as its words say. */
export const readsOnly = (name: string): boolean => {
  const own = ownTool(name)
  return own === undefined
    ? READS.has(toolWords(sourceOf(name)?.tool ?? name).split(' ')[0] ?? '')
    : own.does !== undefined
}
