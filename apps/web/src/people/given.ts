// What someone just shared with the person: a story of the hall, once (ADR 0085), on whichever
// device they see it first.

import {
  givenMark,
  type PersonView,
  type SharedRoomView,
  type ShareLevel,
} from '@workers-intelligence-commons/wica-client/api'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { say } from '../language/i18n.ts'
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

const CAN: Readonly<Record<'agent' | 'channel', Readonly<Record<ShareLevel, () => string>>>> = {
  agent: {
    see: () => say('people:givenAgentSee'),
    use: () => say('people:givenAgentUse'),
    manage: () => say('people:givenAgentManage'),
  },
  channel: {
    see: () => say('people:givenChannelSee'),
    use: () => say('people:givenChannelUse'),
    manage: () => say('people:givenChannelManage'),
  },
}

/** What the person may do with what was shared with them. */
export const givenWords = ({ room }: Given) => CAN[room.kind][room.level ?? 'see']()
