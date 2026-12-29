// What sharing a room gives, in the language shown and in the words its owner reads before they do it.
// The server says the same to the agents, in English alone (`sharingWords` of the client): a change
// to one is a change to the other.

import type { ReachView, ShareLevel } from '@workers-intelligence-commons/wica-client/api'
import { listed } from '../language/format.ts'
import { say } from '../language/i18n.ts'

/** How many tools a sentence names before it counts the rest. */
const NAMED = 4

/** What someone can have the Wicamarade use; `null` when it uses nothing. */
function toolWords(tools: ReachView['tools']): string | null {
  if (tools === null) return say('people:actEveryTool')
  if (tools.length === 0) return null
  const more = tools.length - NAMED
  const named = [
    ...tools.slice(0, NAMED),
    ...(more > 0 ? [say('people:moreTools', { number: more })] : []),
  ]
  return say('people:actTools', { tools: listed(named) })
}

/** Everything the other one can read, and what they can have it do. A channel has no reach. */
export function sharingWords(
  who: string,
  name: string,
  level: ShareLevel,
  reach: ReachView | null,
): string {
  if (level === 'see')
    return say(reach === null ? 'people:readsAllOnly' : 'people:readsAgentOnly', { who, name })
  const settles =
    level === 'manage'
      ? [say('people:actSettings'), say('people:actAgree'), say('people:actShare')]
      : []
  if (reach === null) {
    const acts = listed([say('people:actWrite'), say('people:actWake'), ...settles])
    return say('people:readsAll', { who, name, acts })
  }
  const uses = toolWords(reach.tools)
  const acts = listed([say('people:actTalk'), ...(uses === null ? [] : [uses]), ...settles])
  const reads = say('people:readsAgent', { who, name, acts })
  return reach.yolo ? `${reads} ${say('people:actsAlone', { name })}` : reads
}
