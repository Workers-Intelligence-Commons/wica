// What the rules on tool calls of before ADR 0084 become as permissions. A rule matched calls by
// patterns and conditions, and the first of a list answered; a permission names one thing. So each
// thing a permission can name gets the answer the rules gave it, and where they told calls on the
// same thing apart, the strictest of what they said.

import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import {
  type Answer,
  ANSWERS,
  answerTo,
  type Asker,
  type Permission,
  type PermissionLevel,
  type PermissionTarget,
} from '../permissions/port.ts'
import {
  EARLIER_ALWAYS_ASKED,
  EARLIER_CHANGES,
  EARLIER_MACHINE_CHANGES,
  EARLIER_MACHINE_READS,
  EARLIER_READS,
  RENAMED,
} from './earlier-actions.ts'

/**
 * A rule as it was stored: it could end at `until`, apply again from `since`, and hold for the calls
 * of one program or of Wicamarades alone.
 */
export type ToolRule = PermissionRule & {
  readonly until?: string
  readonly since?: string
  readonly program?: string
  readonly onlyAgents?: true
}

/** A Connector as the rules knew it: by the names of its accounts. */
export type EarlierConnector = {
  readonly id: string
  readonly name: string
  readonly accounts: readonly { readonly id: string; readonly label: string }[]
}

/** One thing a permission can name, with the names its calls had. */
type Thing = {
  readonly on: PermissionTarget
  /** The whole names; or, with `open`, how the names of its calls begin. */
  readonly names: readonly string[]
  readonly open: boolean
  readonly reads?: boolean
  readonly source?: string
}

type Match = 'every' | 'some' | 'none'

const strictest = (a: Answer | null, b: Answer | null): Answer | null =>
  a === null || (b !== null && ANSWERS.indexOf(b) < ANSWERS.indexOf(a)) ? b : a

const patternsOf = ({ tool }: ToolRule): readonly string[] | null =>
  tool === undefined ? null : typeof tool === 'string' ? [tool] : tool

const escaped = (text: string) => text.replaceAll(/[.+?^${}()|[\]\\]/gu, '\\$&')
const matches = (pattern: string, name: string) =>
  new RegExp(`^${pattern.split('*').map(escaped).join('.*')}$`, 'su').test(name)

/** Which of the calls named `name`, or whose name begins so, a pattern matches. */
function matchOf(pattern: string, name: string, open: boolean): Match {
  if (!open) return matches(pattern, name) ? 'every' : 'none'
  const at = pattern.indexOf('*')
  // One that names a single tool is about that tool, which is a thing of its own.
  if (at < 0) return 'none'
  const head = pattern.slice(0, at)
  if (at === pattern.length - 1 && name.startsWith(head)) return 'every'
  return name.startsWith(head) || head.startsWith(name) ? 'some' : 'none'
}

/** Which calls on `thing` the names a rule gives match. */
function named(rule: ToolRule, { on, names, open }: Thing): Match {
  const patterns = patternsOf(rule)
  if (patterns === null || patterns.includes('*')) return 'every'
  // What is said of some tools is said of each of them, never of everything.
  if (Object.keys(on).length === 0) return 'none'
  const found = names.map((name): Match => {
    const each = patterns.map((pattern) => matchOf(pattern, name, open))
    return each.includes('every') ? 'every' : each.includes('some') ? 'some' : 'none'
  })
  if (found.every((it) => it === 'none')) return 'none'
  return found.every((it) => it === 'every') ? 'every' : 'some'
}

/** What a rule says besides its answer and the names, which calls on the same thing may differ in. */
function told(rule: ToolRule, { on, reads, source }: Thing): Match {
  const {
    tool: _tool,
    answer: _answer,
    name: _name,
    program: _program,
    onlyAgents: _onlyAgents,
    until,
    since,
    annotations,
    meta,
    ...conditions
  } = rule as ToolRule & { readonly reason?: string }
  const { reason: _reason, ...others } = conditions
  let all = until === undefined && since === undefined && Object.keys(others).length === 0
  // What is said of a kind of tools is said of each tool of the kind, never of everything.
  const kinds = annotations !== undefined || meta !== undefined
  if (kinds && Object.keys(on).length === 0) return 'none'
  for (const [hint, value] of Object.entries(annotations ?? {})) {
    if (hint !== 'readOnlyHint' || reads === undefined) all = false
    else if (value !== reads) return 'none'
  }
  for (const [key, value] of Object.entries(meta ?? {})) {
    if (key !== 'source' || source === undefined) all = false
    else if (value !== source) return 'none'
  }
  return all ? 'every' : 'some'
}

const ANSWER = { allow: 'yolo', pending: 'ask', deny: 'no' } as const

/** The rules that still say something at `now`: a time that is over ends one or brings it back. */
const current = (rules: readonly ToolRule[], now: Date): readonly ToolRule[] =>
  rules.flatMap((rule) => {
    const { until, since, ...rest } = rule
    if (until !== undefined && new Date(until) <= now) return []
    const later = since !== undefined && new Date(since) > now
    return [
      {
        ...rest,
        ...(until === undefined ? {} : { until }),
        ...(later ? { since } : {}),
      } as ToolRule,
    ]
  })

/** What a list of rules answers for `thing`; `null` when it says nothing of it. */
function answerOf(rules: readonly ToolRule[], thing: Thing): Answer | null {
  let some: Answer | null = null
  for (const rule of rules) {
    const both = [named(rule, thing), told(rule, thing)]
    if (both.includes('none')) continue
    const answer = ANSWER[rule.answer]
    if (both.every((it) => it === 'every')) return strictest(some, answer)
    // What lets only some calls through lets none through as a permission.
    if (answer !== 'yolo') some = strictest(some, answer)
  }
  return some
}

/** Everything a permission can name that `rules` may speak of, the least precise first. */
function thingsOf(
  connectors: readonly EarlierConnector[],
  rules: readonly ToolRule[],
): readonly Thing[] {
  const prefixOf = (connector: EarlierConnector, label: string) =>
    label === connector.name ? label : `${connector.name}_${label}`
  const held = connectors.flatMap((it) => it.accounts.map(({ label }) => prefixOf(it, label)))
  /** How the names of a Connector's tools begin, whoever is nearer when two are named alike. */
  const prefixes = (connector: EarlierConnector) =>
    connector.accounts.flatMap(({ id, label }) => {
      const own = prefixOf(connector, label)
      if (held.filter((it) => it === own).length < 2) return [`${own}__`]
      const far = id.toLowerCase().replaceAll(/[^a-z0-9]/gu, '')
      return [`${own}__`, `${own}_${far.slice(0, 8)}__`, `${own}_${far}__`]
    })
  const single = new Set(
    rules.flatMap((rule) => patternsOf(rule) ?? []).filter((it) => !it.includes('*')),
  )
  const own =
    (reads: boolean, source?: string) =>
    (name: string): Thing => ({
      on: { action: name },
      names: [name, ...(RENAMED[name] ?? [])],
      open: false,
      reads,
      ...(source === undefined ? {} : { source }),
    })
  return [
    { on: {}, names: [''], open: true },
    ...connectors
      .filter(({ accounts }) => accounts.length > 0)
      .map((it): Thing => ({
        on: { connectorId: it.id },
        names: prefixes(it),
        open: true,
        source: 'wica-connector',
      })),
    ...EARLIER_READS.map(own(true)),
    ...EARLIER_CHANGES.map(own(false)),
    ...Object.keys(RENAMED).map(own(false)),
    ...EARLIER_MACHINE_READS.map(own(true, 'wica-machine')),
    ...EARLIER_MACHINE_CHANGES.map(own(false, 'wica-machine')),
    ...connectors.flatMap((it) => {
      const starts = prefixes(it)
      const actions = new Set(
        [...single].flatMap((name) =>
          starts.filter((start) => name.startsWith(start)).map((start) => name.slice(start.length)),
        ),
      )
      return [...actions].map((action): Thing => ({
        on: { connectorId: it.id, action },
        names: starts.map((start) => `${start}${action}`),
        open: false,
        source: 'wica-connector',
      }))
    }),
  ]
}

export type EarlierLevel = {
  readonly level: PermissionLevel
  /** Whose calls the answers are for. */
  readonly asker: Asker
  /** The rules of the level itself. */
  readonly rules: readonly ToolRule[]
  /** The lists that answered beside them, where the strictest answer held: the person's. */
  readonly beside?: readonly ToolRule[]
  /** The answers set already that such a call also meets: the person's. */
  readonly above?: readonly Permission[]
  /** The Connectors those calls may reach. */
  readonly connectors: readonly EarlierConnector[]
  readonly now: Date
}

/**
 * The permissions of a level that answer each call as strictly as the rules did, or more. The answers
 * of the level go where its own rules spoke, and wherever those above would now let more through.
 */
export function permissionsFrom(earlier: EarlierLevel): readonly Permission[] {
  const { level, asker, above = [], connectors, now } = earlier
  const own = current(earlier.rules, now)
  const beside = current(earlier.beside ?? [], now)
  const set: Permission[] = []
  for (const thing of thingsOf(connectors, [...own, ...beside])) {
    const spoken = answerOf(own, thing)
    const held = strictest(spoken, answerOf(beside, thing))
    if (held === null) continue
    const always = thing.on.action !== undefined && EARLIER_ALWAYS_ASKED.includes(thing.on.action)
    const wanted = always && held === 'yolo' ? 'ask' : held
    const met = answerTo([...above, ...set], asker, thing.on, 'ask')
    const wider = ANSWERS.indexOf(met.answer) > ANSWERS.indexOf(wanted)
    const unsaid = spoken !== null && (met.from === null || met.answer !== wanted)
    if (wider || unsaid) set.push({ level, on: thing.on, answer: wanted })
  }
  return set
}
