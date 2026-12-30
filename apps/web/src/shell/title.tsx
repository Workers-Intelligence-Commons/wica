// The title of the browser's tab, which follows the page (ADR 0041): the room's name, the hall or
// the page, then Wica, with the count of what waits for the person in front when something does,
// such as "(2) Hall · Wica". It changes as soon as a room is renamed or something new waits.

import { useConversations } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { say, useWords } from '../language/i18n.ts'
import type { Route } from '../navigation.ts'
import { useRooms } from '../people/people.ts'
import { useWaitingCount } from '../rooms/watch.tsx'

/** The names of the rooms, by id, as the lists show them; `undefined` for a room not listed yet. */
export type RoomNames = (id: string) => string | undefined

/** The name of the page in the tab; `null` where only Wica is named, such as while loading. */
export function pageName(route: Route, names: RoomNames = () => undefined): string | null {
  switch (route.page) {
    case 'home':
      return say('shell:tabHall')
    case 'agent':
      return names(route.agentId) ?? null
    case 'conversation':
      return route.conversationId === null
        ? say('shell:tabNewQuestion')
        : (names(route.conversationId) ?? say('shell:quickQuestion'))
    case 'new-wicamarade':
      return say('shell:newWicamarade')
    case 'settings':
      return say('common:settings')
    case 'house':
      return say('common:houseCrab')
    case 'trash':
      return say('common:trash')
    case 'sign-in':
    case 'sign-in-code':
      return say('shell:tabSignIn')
    case 'model-sign-in':
      return say('shell:tabModelSignIn')
    case 'enter':
    case 'link':
      return say('shell:tabComeIn')
    case 'copy':
      return say('shell:tabCopy')
    case 'person':
      return `@${route.username}`
    case 'contacts':
      return say('common:contacts')
    case 'spending':
      return route.bank === null ? say('shell:tabSpending') : say('shell:tabBank')
    case 'pair':
      return say('shell:tabPair')
    case 'consent':
      return say('shell:tabConsent')
    case 'not-found':
      return say('common:noPage')
  }
}

/** The tab's title: the page's name, then Wica, and the count of what waits in front. */
export function tabTitle(page: string | null, waiting = 0): string {
  const named = page === null ? 'Wica' : `${page} · Wica`
  return waiting > 0 ? `(${waiting}) ${named}` : named
}

const useTabTitle = (title: string) =>
  useEffect(() => {
    document.title = title
  }, [title])

/**
 * Names a page that shows no room in the tab: the one `route` names, else `page`, else Wica alone.
 */
export function PageTitle(props: { readonly route: Route | null; readonly page?: string }) {
  useWords()
  useTabTitle(tabTitle(props.route === null ? (props.page ?? null) : pageName(props.route)))
  return null
}

/**
 * Names the page in the tab with the names of the rooms and the count of what waits, as the lists
 * and the rooms' watchers keep them current.
 */
export function RoomTitle(props: { readonly route: Route }) {
  useWords()
  const { agents, channels } = useRooms()
  const { conversations } = useConversations()
  const waiting = useWaitingCount()
  const names: RoomNames = (id) =>
    agents.find((a) => a.id === id)?.name ??
    channels.find((c) => c.id === id)?.title ??
    (conversations.find((c) => c.id === id)?.title || undefined)
  useTabTitle(tabTitle(pageName(props.route, names), waiting))
  return null
}
