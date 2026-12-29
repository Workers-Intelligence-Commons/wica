// What an open page does for the notifications of this browser: it says whether the person is in
// front of it, opens what they press, and has what they saw leave the screen.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { application } from '../application.ts'
import { basePath, goTo } from '../navigation.ts'
import { useSeen } from '../rooms/use-seen.ts'
import { isHere } from '../ui/person-here.ts'
import { arriveAt } from '../conversation/arrival.ts'
import { agree, clearSeen } from './device.ts'
import type { ToPage } from './messages.ts'

/** The wait after something was seen, during which Wica learns it too. */
const SAVED_MS = 2000

export function FollowNotifications(props: { readonly person: string }) {
  const { person } = props
  const client = useWicaClient()
  const seen = useSeen()
  useEffect(() => {
    // Opened from a notification: the room takes the item, and the address goes on without it.
    if (new URLSearchParams(location.search).has('at'))
      goTo(arriveAt(`${location.pathname}${location.search}`), { replace: true })
    const settle = () => void agree(client, person).catch(() => undefined)
    settle()
    application()?.connected(settle)
    if (!('serviceWorker' in navigator)) return
    const hear = (event: MessageEvent<ToPage | null>) => {
      const asked = event.data
      if (asked?.wica === 'here') event.ports[0]?.postMessage(!document.hidden && isHere())
      if (asked?.wica === 'open') {
        event.ports[0]?.postMessage(true)
        goTo(arriveAt(`${basePath()}${asked.path}`))
      }
    }
    navigator.serviceWorker.addEventListener('message', hear)
    navigator.serviceWorker.startMessages()
    return () => navigator.serviceWorker.removeEventListener('message', hear)
  }, [client, person])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void clearSeen(client).catch(() => undefined), SAVED_MS)
    }
    soon()
    const forget = seen?.subscribe(soon)
    document.addEventListener('visibilitychange', soon)
    return () => {
      clearTimeout(timer)
      forget?.()
      document.removeEventListener('visibilitychange', soon)
    }
  }, [client, seen])
  return null
}
