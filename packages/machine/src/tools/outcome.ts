import type {
  ConfirmableAction,
  Decision,
  Policy,
  PolicyRefusal,
  SettingsAddition,
} from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'

/** Why a tool of the machine did not do what it was asked. */
export type ToolFailure =
  | PolicyRefusal
  | { readonly _tag: 'NotConfirmed'; readonly action: ConfirmableAction }
  /** The machine asks its person each time, for the reason `why`, and nobody could answer. */
  | { readonly _tag: 'NobodyToAsk'; readonly why: string }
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

/**
 * The person's answer about a request their settings neither allow nor deny (ADR 0048): accept
 * this time, always accept, refuse this time, or always refuse.
 */
export type Answer = 'once' | 'always' | 'not-now' | 'never'

/**
 * Asks the person at the machine about a request their settings do not decide. `always` and
 * `never` are the rules each "always" answer adds to the settings, for the question to show.
 * `null` when no one can answer, such as on a server without a terminal.
 */
export type Ask = (question: {
  readonly action: ConfirmableAction
  readonly summary: string
  readonly always: readonly SettingsAddition[]
  readonly never: readonly SettingsAddition[]
  /**
   * Why the person is asked each time, whatever their settings allow, and what would change it
   * (ADR 0056). No answer then holds for later: `always` is empty, and is not offered.
   */
  readonly eachTime?: string
}) => Promise<Answer | null>

/** The question of a machine where no one can answer: every undecided request is refused. */
export const noOneToAsk: Ask = async () => null

/** What every tool of the machine checks against before acting. */
export type Guard = {
  /** The policy now; it grows as the person's answers add rules. */
  readonly policy: Policy
  /** The folder `~` means in the rules answers add; absent, the user's home folder. */
  readonly home?: string
  readonly confirm: Confirm
  /** Absent, nobody is asked, and an undecided request is refused. */
  readonly ask?: Ask
  /** Adds the rules of an "always" answer to the settings; absent, the answer holds this time only. */
  readonly remember?: (additions: readonly SettingsAddition[]) => Promise<void>
}

/**
 * The guard of a machine whose policy is `settings`' as it grows: an "always" answer adds its
 * rules through `settings` alone, since only the machine writes its settings (ADR 0048), and a
 * rule it could not add goes to `onAddFailure`, the answer holding this time only.
 */
export function settingsGuard<F extends { readonly _tag: string }>(
  settings: {
    readonly policy: Policy
    readonly home: string
    add(additions: readonly SettingsAddition[]): Promise<Result<void, F>>
  },
  person: {
    readonly confirm?: Confirm | undefined
    readonly ask?: Ask | undefined
    readonly onAddFailure?: ((failure: F) => void) | undefined
  },
): Guard {
  return {
    get policy() {
      return settings.policy
    },
    home: settings.home,
    confirm: person.confirm ?? noOneToConfirm,
    ask: person.ask ?? noOneToAsk,
    remember: async (additions) => {
      const added = await settings.add(additions)
      if (!added.ok) person.onAddFailure?.(added.failure)
    },
  }
}

/**
 * Whether `action` may go ahead, as `decision` found: a denial refuses it; an allowance still
 * asks for the confirmation the settings require; an undecided request asks the person, whose
 * answer counts as this time's confirmation (ADR 0048). When nobody can answer, the request gets
 * the refusal the settings would give, so Wica hears it like any other.
 *
 * With `eachTime`, the reason why this computer cannot let the settings allow the request in
 * advance, the person is asked even about what they allow, and their answer holds this time only.
 */
export async function authorize(
  guard: Guard,
  decision: Decision,
  action: ConfirmableAction,
  summary: string,
  eachTime?: string,
): Promise<Result<void, ToolFailure>> {
  if (decision.kind === 'deny') return fail(decision.refusal)
  if (eachTime !== undefined) {
    const never = decision.kind === 'ask' ? decision.deny : []
    const answer = await (guard.ask ?? noOneToAsk)({ action, summary, always: [], never, eachTime })
    if (answer === null) return fail({ _tag: 'NobodyToAsk', why: eachTime })
    if (answer === 'never') await guard.remember?.(never)
    return answer === 'once' ? ok(undefined) : fail({ _tag: 'NotConfirmed', action })
  }
  if (decision.kind === 'allow') return confirmed(guard, action, summary)
  const answer = await (guard.ask ?? noOneToAsk)({
    action,
    summary,
    always: decision.allow,
    never: decision.deny,
  })
  if (answer === null) return fail(decision.refusal)
  if (answer === 'always') await guard.remember?.(decision.allow)
  if (answer === 'never') await guard.remember?.(decision.deny)
  return answer === 'once' || answer === 'always'
    ? ok(undefined)
    : fail({ _tag: 'NotConfirmed', action })
}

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
    case 'DeniedFolder':
      return `The machine's policy never exposes ${failure.path}.`
    case 'ReadOnlyFolder':
      return `The machine's policy exposes ${failure.path} read-only.`
    case 'CommandNotAllowed':
      return `The machine's policy does not allow this command: ${failure.reason}.`
    case 'LocalServerNotAllowed':
      return `The machine's policy does not run the Local server ${failure.name}: ${failure.reason}.`
    case 'ProgramNotAllowed':
      return `The machine's policy does not pass on the tools of the program ${failure.name}: ${failure.reason}.`
    case 'DestinationNotAllowed':
      return `The machine's policy does not forward to ${failure.url}: ${failure.reason}.`
    case 'NotConfirmed':
      return `The person at the machine did not confirm this ${failure.action} action.`
    case 'NobodyToAsk':
      return `Nobody at the machine could be asked to allow this. ${failure.why}`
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
