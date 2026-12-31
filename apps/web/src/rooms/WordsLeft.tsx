// Moves the words begun in a story that is gone to the field of the room they were for, and forgets
// the forms whose request waits no more (words-left.ts).

import { useSheets } from '@workers-intelligence-commons/wica-react'
import { useMemo, useEffect, useRef } from 'react'
import { say } from '../language/i18n.ts'
import { forgetForm } from '../conversation/form.ts'
import {
  draftOf,
  formPlaces,
  isHeld,
  moveDraft,
  onceFree,
  onDraftLeft,
  storyDrafts,
} from '../conversation/kept.ts'
import { useNotice } from '../notices.tsx'
import { usePeople, useRooms } from '../people/people.ts'
import { useChannelsForMe } from './reads.ts'
import { useProgramRequests, useRoomStates } from './watch.tsx'
import { isFormOver, leftFor, type Rooms } from './words-left.ts'

/** Moves the words of the stories that are gone. One for the page. */
export function WordsLeft() {
  const { agents } = useRooms()
  const { met, me } = usePeople()
  const others = useMemo(
    () => new Set([...met.values()].filter(({ owner }) => owner !== me?.id).map(({ id }) => id)),
    [met, me],
  )
  const states = useRoomStates()
  const channels = useChannelsForMe()
  const programs = useProgramRequests()
  const sheets = useSheets()
  const notice = useNotice()
  const rooms = useRef<Rooms>({ agents, states, channels, programs, sheets, others })
  rooms.current = { agents, states, channels, programs, sheets, others }
  /** Those that wait until no page of this browser holds them. */
  const asked = useRef(new Set<string>())
  const look = useRef(() => {})
  look.current = () => {
    for (const place of formPlaces()) if (isFormOver(rooms.current, place)) forgetForm(place)
    for (const draft of storyDrafts()) {
      const { place, room } = draft
      // A tab behind leaves it to the one in front, which tells the person where their words went.
      const isLeft = () =>
        !document.hidden && !isHeld(place) && leftFor(rooms.current, draft) !== null
      if (asked.current.has(place) || !isLeft()) continue
      asked.current.add(place)
      void onceFree(place, () => {
        asked.current.delete(place)
        const name = isLeft() ? leftFor(rooms.current, draft) : null
        if (name === null || draftOf(place) === '' || moveDraft(place, room)) return
        notice({ text: say('hall:wordsLeft', { name }) })
      })
    }
  }
  useEffect(() => look.current(), [agents, states, channels, programs, sheets])
  // Once the field that left has left with the rest of its page, and not while it changes places.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = onDraftLeft(() => {
      clearTimeout(timer)
      timer = setTimeout(() => look.current())
    })
    const back = () => look.current()
    document.addEventListener('visibilitychange', back)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', back)
      stop()
    }
  }, [])
  return null
}
