// What the person may do in a room that several people have (ADR 0084): theirs, or somebody's who lets
// them read it, talk to it or manage it.

import type { SharedRoomView } from '@workers-intelligence-commons/wica-client/api'
import type { PersonView } from '@workers-intelligence-commons/wica-client/api'
import { firstNameOf, usePeople } from './people.ts'

export type Standing = {
  /** The room as others have it; `undefined` for one the person keeps to themselves. */
  readonly room: SharedRoomView | undefined
  /** Whose it is; `null` when it is the person's. */
  readonly owner: PersonView | null
  readonly talks: boolean
  readonly manages: boolean
  /** Whether several people may act there, so that what a person did may not be the reader's doing. */
  readonly several: boolean
}

export function useStanding(roomId: string): Standing {
  const { rooms, personOf } = usePeople()
  const room = rooms.get(roomId)
  const level = room?.level ?? null
  return {
    room,
    owner: room === undefined || level === null ? null : personOf(room.owner),
    talks: level !== 'see',
    manages: level === null || level === 'manage',
    several: room !== undefined,
  }
}

/** Why there is no field in a room the person may only read, and whom to ask. */
export const letsReadWords = (owner: PersonView, name: string, channel: boolean) => {
  const who = firstNameOf(owner)
  return `${who} lets you read ${name}, not ${channel ? 'write there' : 'talk to it'}. Ask ${who} to open it further.`
}

/**
 * What the room of someone else lets the person do in the conversation. What waits in a channel is
 * the person's to answer even there: its page reads only the seats of their own Wicamarades.
 */
export const theirs = (
  { owner, talks, manages }: Standing,
  name: string,
  channel: boolean,
): { onlyReads?: { words: string; who?: string }; decides?: string } => {
  if (owner === null || manages) return {}
  const who = firstNameOf(owner)
  if (talks) return channel ? {} : { decides: who }
  const words = letsReadWords(owner, name, channel)
  return { onlyReads: channel ? { words } : { words, who } }
}
