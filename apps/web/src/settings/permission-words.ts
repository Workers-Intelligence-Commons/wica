// What the permissions say on the screen (ADR 0084): the three answers and « as above », where the
// answer above comes from, and the lines a service or a machine holds one by one. Pure.

import type {
  ConnectorView,
  PermissionChoice,
  PermissionHeld,
  PermissionLevelName,
  PermissionPlace,
  PermissionView,
} from '@workers-intelligence-commons/wica-client/api'
import { say } from '../language/i18n.ts'
import { ownTool, sourceOf, toolName, toolWords } from '../conversation/tool-label.ts'

export const ANSWER_WORDS: Readonly<Record<PermissionChoice, string>> = {
  get no() {
    return say('settings:no')
  },
  get ask() {
    return say('settings:ask')
  },
  get yolo() {
    return say('settings:yolo')
  },
}

/** How the names of the tools of a machine begin, which no service may take. */
const MACHINE_TOOL = 'machines__'
export const isMachineTool = (action: string) => action.startsWith(MACHINE_TOOL)

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

/** An action as its line says it: “Sending a message”, “Run command”. */
export function actionWords(action: string): string {
  const own = ownTool(action)
  if (own !== undefined) return own.doing
  return capital(toolWords(sourceOf(action)?.tool ?? action))
}

/** Whose answer it is, as seen from `here`, the level the person sets. */
function whose(from: NonNullable<PermissionHeld['from']>, here: PermissionLevelName): string {
  switch (from.level) {
    case 'instance':
      return say('settings:fromWica')
    case 'organization':
      return from.name === null || from.name === undefined
        ? say('settings:fromOrganization')
        : say('settings:fromNamed', { name: from.name })
    case 'owner':
      return say('settings:fromOwner')
    default: {
      if (from.level !== here) return say('settings:fromMates')
      const { service, machine, action } = from.on
      if (service === undefined && machine === undefined)
        return action === undefined ? say('settings:fromEverything') : say('settings:fromItsLine')
      return service === undefined ? say('settings:fromMachine') : say('settings:fromService')
    }
  }
}

/** An answer with where it comes from: “Ask, from this Wica”. */
export function heldWords(
  { answer, from }: PermissionHeld,
  here: PermissionLevelName,
  on: PermissionPlace,
): string {
  if (answer === null)
    return on.action === undefined ? say('settings:readFreely') : say('settings:ownFreely')
  return say('settings:held', {
    answer: ANSWER_WORDS[answer],
    from: from === null ? say('settings:byDefault') : whose(from, here),
  })
}

/** The choice that leaves the answer to the levels above, with what it gives now. */
export const aboveWords = (view: PermissionView, here: PermissionLevelName): string =>
  here === 'instance' && view.above.from === null
    ? say('settings:defaultIs', {
        held:
          view.above.answer === null
            ? heldWords(view.above, here, view.on)
            : ANSWER_WORDS[view.above.answer],
      })
    : say('settings:aboveIs', { held: heldWords(view.above, here, view.on) })

/** Why what is answered here is not what happens; `null` when it is. */
export function heldBackWords(view: PermissionView, here: PermissionLevelName): string | null {
  if (view.answer === null || view.holds.answer === null || view.answer === view.holds.answer)
    return null
  return say('settings:staysOn', { held: heldWords(view.holds, here, view.on) })
}

export const samePlace = (a: PermissionPlace, b: PermissionPlace) =>
  a.service === b.service && a.machine === b.machine && a.action === b.action

/** The line of `on` when nothing was answered about it alone. */
function unset(
  on: PermissionPlace,
  name: string | null,
  permissions: readonly PermissionView[],
): PermissionView {
  const lineOf = (place: PermissionPlace) => permissions.find((it) => samePlace(it.on, place))
  const { action, ...where } = on
  // An answer about the action everywhere is more precise than one about everything there.
  const everywhere = action === undefined ? undefined : lineOf({ action })?.holds
  const there = lineOf(where)?.holds
  const above =
    everywhere?.from?.on.action === action && everywhere !== undefined ? everywhere : there
  const held = above ?? { answer: 'ask', from: null }
  return { on, name, answer: null, above: held, holds: held }
}

/** The actions of a service the person met, by the names its accounts give its tools. */
export function actionsMet(
  { name, accounts }: Pick<ConnectorView, 'name' | 'accounts'>,
  used: Iterable<string>,
): readonly string[] {
  const sources = new Set([name, ...accounts.map(({ label }) => `${name}_${label}`)])
  return [...used].flatMap((tool) => {
    const from = sourceOf(tool)
    return from !== null && sources.has(from.source) ? [from.tool] : []
  })
}

/** The lines of a service or a machine, one by one: what was answered, then what else is known. */
export function linesOf(
  where: PermissionView,
  actions: readonly string[],
  permissions: readonly PermissionView[],
): readonly PermissionView[] {
  const { service, machine } = where.on
  const answered = permissions.filter(
    ({ on }) => on.service === service && on.machine === machine && on.action !== undefined,
  )
  const known = new Set(answered.map(({ on }) => on.action))
  const others = [...new Set(actions)]
    .filter((action) => !known.has(action))
    .map((action) => unset({ ...where.on, action }, where.name, permissions))
  return [...answered, ...others].toSorted((a, b) =>
    actionWords(a.on.action ?? '').localeCompare(actionWords(b.on.action ?? '')),
  )
}

/** What Wica itself does, one line for each, the lines answered here first. */
export function wicaLines(permissions: readonly PermissionView[]): readonly PermissionView[] {
  const own = permissions.filter(
    ({ on }) =>
      on.action !== undefined &&
      on.service === undefined &&
      on.machine === undefined &&
      !isMachineTool(on.action),
  )
  return own.toSorted(
    (a, b) =>
      Number(b.answer !== null) - Number(a.answer !== null) ||
      actionWords(a.on.action ?? '').localeCompare(actionWords(b.on.action ?? '')),
  )
}

/** What still asks or refuses under a YOLO for everything, and the button that ends it. */
export const stricterWords = (count: number) => ({
  says: say('settings:stricter', { count }),
  remove: say('settings:removeStricter', { count }),
})

/** What “Always allow” names on a request: the tool as the request shows it. */
export const lastingWords = (tool: string) => toolName(tool)
