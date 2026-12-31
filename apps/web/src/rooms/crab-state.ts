// What a Wicamarade's crab does (the wica-interface skill, "The Wicamarades' crabs and their
// presence"): one state, taken from what the conversation holds now, shown the same in every place
// where the crab stands. Pure.

import type { State } from '@workers-intelligence-commons/wica-crab'
import { readsOnly } from '../conversation/tool-label.ts'
import type { ConversationView } from '../conversation/view.ts'

export type { State }

/**
 * What the Wicamarade does, for its crab: what it asks comes first, then a failure it stopped on,
 * then a stop by the person, then its work, by the tool that runs. `stopped`: the person stopped it
 * until they start it again.
 */
export function crabStateOf(view: ConversationView, stopped: boolean): State {
  if (view.waiting) return 'waiting'
  if (view.resumable) return 'failed'
  if (stopped) return 'asleep'
  const last = view.entries.at(-1)
  if (view.working) {
    const running = view.entries.find((e) => e.type === 'tool' && e.state === 'running')
    if (last?.type === 'assistant' && last.streaming) return 'working'
    if (running?.type === 'tool') return readsOnly(running.tool) ? 'reading' : 'working'
    return 'thinking'
  }
  return last?.type === 'assistant' && view.awaited.length === 0 ? 'done' : 'rest'
}
