// A Wicamarade of someone else that works with one of the person's, on a visit at its door: a press
// goes to the channel where they work.

import type { SharedRoomView } from '@workers-intelligence-commons/wica-client/api'
import { Pressable } from 'react-native'
import { say, useWords } from '../language/i18n.ts'
import { navigate } from '../navigation.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { MateCrab } from './Face.tsx'
import { crabWords } from './mates.ts'
import { type People, usePeople } from './people.ts'

export type Visit = {
  readonly id: string
  readonly words: string
  readonly channel: SharedRoomView
}

/** Who works with the Wicamarade `id` now in a channel of several people; `null` when nobody does. */
export function visitOf(id: string, people: People): Visit | null {
  for (const channel of people.rooms.values()) {
    if (channel.kind !== 'channel' || !channel.agents.includes(id)) continue
    for (const at of channel.working ?? []) {
      const other = people.met.get(at)
      if (at === id || other === undefined || other.owner === people.me?.id) continue
      return { id: at, words: crabWords(other.name, people.personOf(other.owner)), channel }
    }
  }
  return null
}

export const useVisit = (id: string): Visit | null => visitOf(id, usePeople())

export const visitWords = ({ words }: Visit) => say('people:visiting', { name: words })

export function VisitorAtDoor({ visit }: { readonly visit: Visit }) {
  const t = useWords()
  return (
    <Pressable
      role="link"
      aria-label={t('people:visitingGo', { name: visit.words })}
      onPress={() => navigate({ page: 'conversation', conversationId: visit.channel.id })}
      style={classes('wica-visitor wic-focus wic-tipped wic-tip-up')}
    >
      <MateCrab id={visit.id} size={46} working />
      <WebText style={classes('wic-tip')} aria-hidden>
        {visitWords(visit)}
      </WebText>
    </Pressable>
  )
}

/** The same visitor in the list of a phone, where the whole row leads to the room. */
export const VisitorInRow = ({ visit }: { readonly visit: Visit }) => (
  <WebView style={classes('wica-visitor-row')} aria-hidden>
    <MateCrab id={visit.id} size={34} working />
  </WebView>
)
