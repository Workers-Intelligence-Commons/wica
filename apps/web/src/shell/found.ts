// The messages that hold the words a person looks for (ADR 0099), in every conversation of theirs
// and in each room someone shares with them, whose own Wica may answer for it.

import type { FoundMessageView } from '@workers-intelligence-commons/wica-client/api'
import { fold, wordsOf } from '@workers-intelligence-commons/wica-client/said'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect, useMemo, useState } from 'react'
import { usePeople } from '../people/people.ts'

/** The wait after a letter, so that a word typed asks once. */
const TYPING_MS = 250
/** From how many characters the messages are searched: one letter is in all of them. */
const FROM = 2
/** How often one search goes on with conversations not read yet, before it says so. */
const ROUNDS = 20

export type FoundMessages = {
  readonly messages: readonly FoundMessageView[]
  /** `reading`: some conversations are still being read. `partly`: some could not be searched. */
  readonly state: 'none' | 'reading' | 'ready' | 'partly' | 'failed'
  readonly again: () => void
}

const NOTHING = { search: '', messages: [], state: 'none' } as const

const inOrder = (lists: Iterable<readonly FoundMessageView[]>) =>
  [...lists].flat().toSorted((a, b) => b.at.localeCompare(a.at))

export function useFoundMessages(search: string, open: boolean): FoundMessages {
  const client = useWicaClient()
  const { rooms, blocked, met } = usePeople()
  const shared = [...rooms.values()].filter(({ level, room }) => level !== null && room !== null)
  const places = shared.map(({ id }) => id).join('\n')
  const words = wordsOf(search).join(' ')
  const on = open && fold(words).folded.length >= FROM
  const [tries, setTries] = useState(0)
  const [found, setFound] = useState<Omit<FoundMessages, 'again'> & { readonly search: string }>(
    NOTHING,
  )
  useEffect(() => {
    if (!on) return setFound(NOTHING)
    const run = { over: false }
    const lists = new Map<string | undefined, readonly FoundMessageView[]>()
    let failures = 0
    const all = [undefined, ...places.split('\n').filter((id) => id !== '')]
    const tell = (state: FoundMessages['state']) => {
      if (!run.over) setFound({ search: words, messages: inOrder(lists.values()), state })
    }
    const look = async (place: string | undefined) => {
      for (let round = 0; round < ROUNDS && !run.over; round++) {
        const answer = await client.findMessages(words, place)
        // A room no longer shared has nothing to give any more, which is no failure.
        if (!answer.ok && place !== undefined && answer.failure._tag !== 'NetworkFailed') return
        if (!answer.ok) return void failures++
        lists.set(place, answer.value.messages)
        tell('reading')
        if (!answer.value.more) return
      }
      failures++
    }
    const timer = setTimeout(async () => {
      tell('reading')
      await Promise.all(all.map(look))
      tell(failures === 0 ? 'ready' : failures === all.length ? 'failed' : 'partly')
    }, TYPING_MS)
    return () => {
      run.over = true
      clearTimeout(timer)
    }
  }, [client, on, words, places, tries])
  const messages = useMemo(
    () =>
      found.messages.filter(({ sender, by }) => {
        const whose = by === 'agent' && sender !== null ? met.get(sender)?.owner : sender
        return whose == null || !blocked.has(whose)
      }),
    [found.messages, blocked, met],
  )
  // What was found for other words is no answer to these.
  const current = found.search === words
  return {
    messages: current ? messages : [],
    state: !on ? 'none' : current ? found.state : 'reading',
    again: () => setTries((n) => n + 1),
  }
}
