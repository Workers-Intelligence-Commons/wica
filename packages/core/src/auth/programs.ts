// The answer the person gives a program they connect (ADR 0056): whether it sends messages to their
// agents and sets timers without asking each time. It is asked when a key is created.

import { PROGRAM_TOOLS } from '@workers-intelligence-commons/wica-client/api'
import type { Action, Rights } from '../authz/port.ts'
import type { PermissionLevel, PermissionStore } from '../permissions/port.ts'
import type { Principal, Right } from './port.ts'

type ProgramOfPerson = Extract<PermissionLevel, { readonly kind: 'program' }>['program']

/** The right each of those tools needs, whatever the name a credential gives it under. */
const NEEDS: Readonly<Record<(typeof PROGRAM_TOOLS)[number], Action>> = {
  send_to_conversation: 'conversation.talk',
  set_agent_timer: 'agent.manage',
}

/**
 * Whether a program with `rights` may send messages or set timers for the person at all, so that
 * the question is worth asking; `null` when the rights cannot be read.
 */
export async function maySendOrWake(
  { denyOwn }: Pick<Rights, 'denyOwn'>,
  person: string,
  rights: readonly Right[],
): Promise<boolean | null> {
  const program: Principal = { kind: 'person', personId: person, credential: 'api-key', rights }
  for (const tool of PROGRAM_TOOLS) {
    const refused = await denyOwn(program, NEEDS[tool])
    if (refused === null) return true
    if (refused.error === 'StorageUnavailable') return null
  }
  return false
}

/**
 * Keeps the person's answer about a program they connect: whether it sends messages to their agents
 * and sets timers without asking each time.
 */
export async function answerProgram(
  permissions: Pick<PermissionStore, 'set'>,
  personId: string,
  program: ProgramOfPerson,
  answer: 'allow' | 'pending',
): Promise<boolean> {
  for (const action of PROGRAM_TOOLS) {
    const kept = await permissions.set(
      { kind: 'program', personId, program },
      { action },
      answer === 'allow' ? 'yolo' : 'ask',
    )
    if (!kept.ok) return false
  }
  return true
}
