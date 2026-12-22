// What limits a conversation that an agent or a program makes (ADR 0056): decided here alone, for an
// agent it creates, one it gives a conversation, a conversation it starts and a sub-agent, so that
// none is ever freer than its maker. A new kind of limit comes here.

import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import { delegate, type Grants, type TimedRule } from '../authz/port.ts'
import type { Cap } from '../quotas/port.ts'
import type { Conversation } from './port.ts'

/** Everything that limits a conversation and is kept with it. */
export type Limits = Pick<Conversation, 'grants' | 'rules' | 'organizationId'>

/** What an agent may spend, and how often it may wake by itself; `null` without its own limit. */
export type Budget = { readonly cap: Cap | null; readonly dailyWakes: number | null }

/**
 * The limits of what an agent makes: its place, its rules, and what is asked within what it has.
 * What it has, or lacks, until a moment ends at that moment there too.
 */
export const withinMaker = (maker: Limits, asked: Grants): Limits => ({
  grants: delegate(maker, asked),
  rules: maker.rules,
  organizationId: maker.organizationId,
})

/**
 * The person's rules that hold one program back, as the rules of what it makes. One that lets the
 * program go ahead is for that program alone, and is not handed on.
 */
export const rulesOfProgram = (
  personal: readonly TimedRule[],
  program: string | undefined,
): readonly PermissionRule[] =>
  personal.flatMap((rule) => {
    if (rule.program === undefined || rule.program !== program || rule.answer === 'allow') return []
    const { program: _program, ...own } = rule
    return [own as PermissionRule]
  })
