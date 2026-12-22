// The tools a rule can name, so that the person picks one by what it does and never has to know
// how Wica spells it: those their Wicamarades used, every tool of each service they connected, and
// Wica's own. A rule says the same words, with its exact name beside them. Pure.

import type { ConnectorView, PermissionRule } from '@workers-intelligence-commons/wica-client'
import { OWN_TOOLS, sourceWords, toolName } from '../conversation/tool-label.ts'

/** A tool, or every tool of a service: `pattern` is what the rule holds, `words` what it means. */
export type KnownTool = { readonly pattern: string; readonly words: string }

const SEPARATOR = '__'

/** What a rule's pattern means, in words. */
export function patternWords(pattern: string): string {
  if (pattern === '*') return 'Every tool'
  const every = /^([^*]+?)(?:__)?\*$/u.exec(pattern)
  if (every?.[1] !== undefined) return `Every tool of ${sourceWords(every[1])}`
  return pattern.includes('*') ? `Tools named like ${pattern}` : toolName(pattern)
}

/** The pattern of every tool of one account of a Connector, as Wica names them. */
const everyToolOf = (connector: ConnectorView): readonly string[] =>
  connector.accounts.map((account) =>
    account.label === connector.name
      ? `${connector.name}${SEPARATOR}*`
      : `${connector.name}_${account.label}${SEPARATOR}*`,
  )

const named = (patterns: readonly string[]) =>
  [...new Set(patterns)].map((pattern) => ({ pattern, words: patternWords(pattern) }))

/** The tools to offer: the services first, then each tool used, then Wica's own, by their words. */
export function knownTools(
  connectors: readonly ConnectorView[],
  used: Iterable<string>,
): readonly KnownTool[] {
  const byWords = (a: KnownTool, b: KnownTool) => a.words.localeCompare(b.words)
  const own = new Set(OWN_TOOLS)
  const services = named(connectors.flatMap(everyToolOf)).toSorted(byWords)
  const seen = named([...used].filter((name) => !own.has(name))).toSorted(byWords)
  const all = [...services, ...seen, ...named(OWN_TOOLS).toSorted(byWords)]
  // Two tools that read the same take their exact name, or nobody could tell which one they pick.
  const alike = (words: string) => all.filter((tool) => tool.words === words).length > 1
  return all.map((tool) =>
    alike(tool.words) ? { ...tool, words: `${tool.words} (${tool.pattern})` } : tool,
  )
}

const escape = (text: string) => text.replaceAll(/[.+?^${}()|[\]\\]/gu, '\\$&')

/** Whether a rule's pattern covers `name`, a tool or a service's pattern, as Wica reads it. */
const covers = (pattern: string, name: string) =>
  new RegExp(`^${pattern.split('*').map(escape).join('.*')}$`, 'u').test(name)

/**
 * The pattern meant by what the person typed: its words, such as “Write note”, name the tool they
 * show, and anything else stays as typed.
 */
export function patternOf(typed: string, known: readonly KnownTool[]): string {
  const text = typed.trim()
  return known.find((tool) => tool.words.toLowerCase() === text.toLowerCase())?.pattern ?? text
}

/** Whether a pattern names a tool the person could have met. */
export const namesSomething = (pattern: string, known: readonly KnownTool[]): boolean =>
  known.some((tool) => covers(pattern, tool.pattern) || covers(tool.pattern, pattern))

/** The patterns of a rule; one that names none covers every tool. */
export const patternsOf = (rule: Pick<PermissionRule, 'tool'>): readonly string[] =>
  rule.tool === undefined ? ['*'] : [rule.tool].flat()
