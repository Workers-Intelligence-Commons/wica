// Where a notification leads inside a room: the item its address names (`?at=`), which the
// conversation brings into view once and then forgets, so that a reload shows its end again.

import { useSyncExternalStore } from 'react'

let arrival: string | null = null
const listeners = new Set<() => void>()
const tell = () => {
  for (const listener of listeners) listener()
}

/** Takes the item out of `path`, keeps it for the room, and answers the path without it. */
export function arriveAt(path: string): string {
  const [bare = '/', search = ''] = path.split('?')
  const query = new URLSearchParams(search)
  arrival = query.get('at')
  tell()
  query.delete('at')
  return query.size === 0 ? bare : `${bare}?${query}`
}

export function arrived() {
  arrival = null
  tell()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const read = () => arrival

/** The item the person came to see; `null` when they came for none. */
export const useArrival = () => useSyncExternalStore(subscribe, read, read)
