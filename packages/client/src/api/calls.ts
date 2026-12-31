// The calls of a journal, whether the model made them itself or a script it wrote made them as
// functions (ADR 0104). Both have a permission, a question and a result under their own identifier.
// Pure.

import type { Item, ItemOf } from '@workers-intelligence-commons/harness'

/** A call of a tool. One made by a script names the call of that script in `within`. */
export type CallItem = ItemOf<'tool_call'> | ItemOf<'function_call'>

/** The tool a model runs a script with, as the harness names it. */
export const RUN_SCRIPT = 'run_script'

export const isCall = (item: Item | undefined): item is CallItem =>
  item?.kind === 'tool_call' || item?.kind === 'function_call'

/** The calls that scripts made, each with the call of its script. */
export const scriptOfCalls = (items: readonly Item[]): ReadonlyMap<string, string> =>
  new Map(
    items.flatMap((item) => (item.kind === 'function_call' ? [[item.callId, item.within]] : [])),
  )
