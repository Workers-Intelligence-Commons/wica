// The rule the person gives a program they connect (ADR 0056): whether it sends messages to their
// agents and sets timers without asking each time. It is asked when a key is created, and the
// programs connected before the question existed get the answer they lived by.

import { PROGRAM_TOOLS, type ToolRule } from '@workers-intelligence-commons/wica-client/api'
import type { Action, Rights } from '../authz/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { AuthStores, Principal, Right } from './port.ts'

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

/** The person's answer about the program, as a rule of theirs. */
export const ruleOfProgram = (
  program: string,
  name: string,
  answer: 'allow' | 'pending',
): ToolRule => ({ name, program, tool: [...PROGRAM_TOOLS], answer })

type Unavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Where a person's rules on tool calls are kept. */
type PersonalRules = {
  permissionRules(personId: string): Promise<Result<readonly ToolRule[], Unavailable>>
  setPermissionRules(
    personId: string,
    rules: readonly ToolRule[],
  ): Promise<Result<void, Unavailable>>
}

/**
 * `store`, whose rules of a person hold one for each program they connected before the rules
 * applied to programs: the first time the rules are read or written, wherever they live, each of
 * these programs gets its rule, first in the list, and is then forgotten. A rule the person removes
 * afterwards never comes back.
 */
export function withEarlierPrograms<Store extends PersonalRules>(
  store: Store,
  deps: {
    readonly earlier: AuthStores['earlierPrograms']
    readonly rights: Pick<Rights, 'denyOwn'>
  },
): Store {
  /** The persons whose programs are done with, or under way: the upgrade lists no more of them. */
  const done = new Map<string, ReturnType<typeof settle>>()

  async function settle(personId: string): Promise<Result<void, Unavailable>> {
    const found = await deps.earlier.list(personId)
    if (!found.ok) return found
    if (found.value.length === 0) return ok(undefined)
    const held = await store.permissionRules(personId)
    if (!held.ok) return held
    const rules = held.value
    const added: ToolRule[] = []
    for (const { program, name, rights } of found.value) {
      // It is there when the upgrade stopped half way.
      if (rules.some((rule) => rule.program === program)) continue
      const acts = await maySendOrWake(deps.rights, personId, rights)
      if (acts === null) return fail({ _tag: 'StorageUnavailable', cause: 'the rights' })
      if (acts) added.push(ruleOfProgram(program, name, 'allow'))
    }
    if (added.length > 0) {
      const kept = await store.setPermissionRules(personId, [...added, ...rules])
      if (!kept.ok) return kept
    }
    return deps.earlier.forget(personId)
  }

  const settled = (personId: string) => {
    const known = done.get(personId)
    if (known) return known
    const going = settle(personId).then((result) => {
      if (!result.ok) done.delete(personId)
      return result
    })
    done.set(personId, going)
    return going
  }

  return {
    ...store,
    async permissionRules(personId) {
      const ready = await settled(personId)
      return ready.ok ? store.permissionRules(personId) : ready
    },
    async setPermissionRules(personId, rules) {
      const ready = await settled(personId)
      return ready.ok ? store.setPermissionRules(personId, rules) : ready
    },
  }
}
