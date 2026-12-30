// What limits a conversation that an agent or a program makes (ADR 0056): decided here alone, for an
// agent it creates, one it gives a conversation and a conversation it starts, so that none is ever
// freer than its maker. A new kind of limit comes here.

import { delegate, type Grants } from '../authz/port.ts'
import type { Permission } from '../permissions/port.ts'
import type { Cap } from '../quotas/port.ts'
import type { Conversation } from './port.ts'

/** Everything that limits a conversation and is kept with it. */
export type Limits = Pick<Conversation, 'grants' | 'organizationId'>

/** What an agent may spend, and how often it may wake by itself; `null` without its own limit. */
export type Budget = { readonly cap: Cap | null; readonly dailyWakes: number | null }

/** The limits of what an agent makes: its place, and what is asked within what it has. */
export const withinMaker = (maker: Limits, asked: Grants): Limits => ({
  grants: delegate(maker, asked),
  organizationId: maker.organizationId,
})

/**
 * What the maker's own answers become for what it makes (ADR 0084). A Wicamarade hands on every one
 * of its own. A program hands on those that hold it back: one that lets it go ahead is for it alone.
 * So does a Wicamarade to a copy (ADR 0109), as someone else wrote what that one follows.
 */
export const handedOn = (
  permissions: readonly Permission[],
  toCopy = false,
): readonly Permission[] =>
  permissions.filter(
    ({ level, answer }) => (level.kind !== 'program' && !toCopy) || answer !== 'yolo',
  )
