import type { ConfirmableAction, Policy, PolicyRefusal } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'

/** Why a tool of the machine did not do what it was asked. */
export type ToolFailure =
  | PolicyRefusal
  | { readonly _tag: 'NotConfirmed'; readonly action: ConfirmableAction }
  | { readonly _tag: 'InvalidInput'; readonly message: string }
  | { readonly _tag: 'NotFound'; readonly what: string }
  | { readonly _tag: 'Failed'; readonly message: string }

export type ToolOutcome = Result<string, ToolFailure>

/**
 * Asks the person at the machine to confirm an action. `false` when they refuse, or when no one
 * can answer, such as on a server without a terminal.
 */
export type Confirm = (request: {
  readonly action: ConfirmableAction
  readonly summary: string
}) => Promise<boolean>

/** The confirmation of a machine where no one can confirm: every action that needs one is refused. */
export const noOneToConfirm: Confirm = async () => false

/** What every tool of the machine checks against before acting. */
export type Guard = { readonly policy: Policy; readonly confirm: Confirm }

/** Passes when the policy needs no confirmation for `action`, or when the person confirms. */
export async function confirmed(
  guard: Guard,
  action: ConfirmableAction,
  summary: string,
): Promise<Result<void, ToolFailure>> {
  if (!guard.policy.confirm.includes(action)) return ok(undefined)
  return (await guard.confirm({ action, summary }))
    ? ok(undefined)
    : fail({ _tag: 'NotConfirmed', action })
}

/** A readable sentence for a failure, for the agent that called the tool. */
export function describeFailure(failure: ToolFailure): string {
  switch (failure._tag) {
    case 'OutsideFolders':
      return `The machine's policy does not expose ${failure.path}.`
    case 'ReadOnlyFolder':
      return `The machine's policy exposes ${failure.path} read-only.`
    case 'CommandNotAllowed':
      return `The machine's policy does not allow this command: ${failure.reason}.`
    case 'LocalServerNotAllowed':
      return `The machine's policy does not run the Local server ${failure.name}: ${failure.reason}.`
    case 'NotConfirmed':
      return `The person at the machine did not confirm this ${failure.action} action.`
    case 'InvalidInput':
      return `Invalid input: ${failure.message}`
    case 'NotFound':
      return `Not found: ${failure.what}`
    case 'Failed':
      return failure.message
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const invalid = (message: string): never => {
  throw new InvalidInput(message)
}

/** Reads the arguments of a tool call; each reader returns `undefined` for a missing optional. */
export function args(input: unknown) {
  const record = isObject(input) ? input : {}
  return {
    string(key: string): string {
      const v = record[key]
      return typeof v === 'string' ? v : invalid(`"${key}" must be text`)
    },
    optionalString(key: string): string | undefined {
      const v = record[key]
      return v === undefined || typeof v === 'string' ? v : invalid(`"${key}" must be text`)
    },
    optionalNumber(key: string): number | undefined {
      const v = record[key]
      if (v === undefined) return undefined
      return typeof v === 'number' && Number.isFinite(v) && v >= 0
        ? v
        : invalid(`"${key}" must be a number of at least 0`)
    },
    optionalBoolean(key: string): boolean | undefined {
      const v = record[key]
      return v === undefined || typeof v === 'boolean'
        ? v
        : invalid(`"${key}" must be true or false`)
    },
    optionalObject(key: string): Record<string, unknown> | undefined {
      const v = record[key]
      return v === undefined || isObject(v) ? v : invalid(`"${key}" must be an object`)
    },
  }
}

/** Thrown by `args` readers, and turned into an `InvalidInput` failure by the server. */
export class InvalidInput extends Error {
  override name = 'InvalidInput'
}
