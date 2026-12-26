// The title of the browser's tab, which follows the page (ADR 0041): the room's name, the hall or
// the page, then Wica, with the count of what waits for the person in front when something does,
// such as "(2) Hall · Wica". It changes as soon as a room is renamed or something new waits.

import { useAgents, useChannels, useConversations } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { useIsGuest } from '../guest.ts'
import type { Route } from '../navigation.ts'
import { useWaitingCount } from '../rooms/watch.tsx'

/** The names of the rooms, by id, as the lists show them; `undefined` for a room not listed yet. */
export type RoomNames = (id: string) => string | undefined

/** The name of the page in the tab; `null` where only Wica is named, such as while loading. */
export function pageName(route: Route, names: RoomNames = () => undefined): string | null {
  switch (route.page) {
    case 'home':
      return 'Hall'
    case 'agent':
      return names(route.agentId) ?? null
    case 'conversation':
      return route.conversationId === null
        ? 'New quick question'
        : (names(route.conversationId) ?? 'Quick question')
    case 'new-wicamarade':
      return 'New Wicamarade'
    case 'settings':
      return 'Settings'
    case 'house':
      return 'The house crab'
    case 'trash':
      return 'Trash'
    case 'sign-in':
    case 'sign-in-code':
      return 'Sign in'
    case 'model-sign-in':
      return 'Model sign-in'
    case 'reset-password':
      return 'New password'
    case 'pair':
      return 'Pair a machine'
    case 'consent':
      return 'Allow an application'
    case 'not-found':
      return 'No such page'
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
  useTabTitle(tabTitle(props.route === null ? (props.page ?? null) : pageName(props.route)))
  return null
}

/**
 * Names the page in the tab with the names of the rooms and the count of what waits, as the lists
 * and the rooms' watchers keep them current.
 */
export function RoomTitle(props: { readonly route: Route }) {
  const { agents } = useAgents()
  const { channels } = useChannels()
  const { conversations } = useConversations()
  const waiting = useWaitingCount()
  // A guest's conversations are not called quick questions.
  const guest = useIsGuest()
  const names: RoomNames = (id) =>
    agents.find((a) => a.id === id)?.name ??
    channels.find((c) => c.id === id)?.title ??
    (conversations.find((c) => c.id === id)?.title || undefined)
  const page =
    guest && props.route.page === 'conversation' && props.route.conversationId === null
      ? 'New conversation'
      : pageName(props.route, names)
  useTabTitle(tabTitle(page, waiting))
  return null
}
