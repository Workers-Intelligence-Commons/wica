// What someone just shared with the person: a story of the hall, once (ADR 0085), on whichever
// device they see it first.

import {
  givenMark,
  type PersonView,
  type SharedRoomView,
} from '@workers-intelligence-commons/wica-client/api'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { useSeen } from '../rooms/use-seen.ts'
import { usePeople } from './people.ts'

export type Given = { readonly room: SharedRoomView; readonly by: PersonView }

const never = () => () => {}

export function useGiven(): readonly Given[] {
  const { rooms, me, personOf } = usePeople()
  const seen = useSeen()
  const read = useCallback(
    () =>
      seen === null
        ? ''
        : [...rooms.values()]
            .filter(
              ({ id, given, level }) =>
                given !== undefined &&
                level !== null &&
                given.by !== me?.id &&
                seen.of(givenMark(id)) === null,
            )
            .map(({ id }) => id)
            .join(' '),
    [seen, rooms, me],
  )
  const news = useSyncExternalStore(seen?.subscribe ?? never, read, read)
  return useMemo(
    () =>
      news.split(' ').flatMap((id): Given[] => {
        const room = rooms.get(id)
        return room?.given == null ? [] : [{ room, by: personOf(room.given.by ?? room.owner) }]
      }),
    [news, rooms, personOf],
  )
}

const CAN: Readonly<Record<'agent' | 'channel', Readonly<Record<string, string>>>> = {
  agent: {
    see: 'You can read its conversations.',
    use: 'You can talk to it, and read its conversations.',
    manage: 'You can talk to it, change it and share it.',
  },
  channel: {
    see: 'You can read what is said there.',
    use: 'You can read it and write there.',
    manage: 'You can write there, change who is in it and share it.',
  },
}

/** What the person may do with what was shared with them. */
export const givenWords = ({ room }: Given) => CAN[room.kind][room.level ?? 'see'] ?? ''
