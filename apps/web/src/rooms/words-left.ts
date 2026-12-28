// What the person began in a story that is gone, for example news they read or a question answered
// elsewhere: nothing shows its field any more, so its words go to the field of the room they were
// for, after those already there (the wica-interface skill, "What waits is a pile of stories"). A
// form goes with its request: it is kept while the request waits, and forgotten afterwards. Pure:
// WordsLeft.tsx does it.

import type { AgentRow, ChannelRow } from '@workers-intelligence-commons/wica-client'
import { seatId } from '@workers-intelligence-commons/wica-client'
import { draftFor, waitingOf, withHeld } from './waiting.ts'
import type { ProgramRequests, RoomState } from './watch.tsx'

export type Rooms = {
  readonly agents: readonly AgentRow[]
  readonly states: ReadonlyMap<string, RoomState>
  readonly channels: readonly ChannelRow[]
  /** The Wicamarades of other people, whose seats tell the person nothing. */
  readonly others?: ReadonlySet<string>
  readonly programs: ProgramRequests
}

/** Who the words begun for a story are for, once that story is gone; `null` while it may be there. */
export function leftFor(
  { agents, states, channels, others }: Omit<Rooms, 'programs'>,
  { place, room }: { readonly place: string; readonly room: string },
): string | null {
  const agent = agents.find(({ id }) => id === room)
  const channel = channels.find(({ id }) => id === room)
  // What a room that did not report yet has to say is not known.
  const known =
    channel === undefined
      ? agent !== undefined && states.has(room)
      : (channel.members ?? []).every(
          (member) => others?.has(member) === true || states.has(seatId(room, member)),
        )
  if (!known) return null
  const stories = withHeld(waitingOf(agents, states, channels), channels)
  if (stories.some((story) => draftFor(story) === place)) return null
  return agent?.name ?? (channel?.title || 'Untitled')
}

/** Whether the request a form was begun for waits no more. */
export function isFormOver(
  { states, programs }: Omit<Rooms, 'agents' | 'channels'>,
  place: string,
) {
  const at = place.lastIndexOf(' ')
  const caller = place.slice(0, at)
  const callId = place.slice(at + 1)
  if (caller.startsWith('program:') || caller.startsWith('check:'))
    return (
      programs.known && !programs.waiting.some((it) => it.caller === caller && it.callId === callId)
    )
  const state = states.get(caller.replace(/^agent:/u, ''))
  return state !== undefined && !state.requests.some((it) => it.callId === callId)
}
