// How many replies of a room the person has not read: Wica keeps no mark of what was read, so this
// browser counts the replies the person saw in each room. A room this browser never counted starts
// with everything read, so that the first visit does not flood the rooms with counts.

const key = (conversationId: string) => `wica:seen:${conversationId}`

/** The replies seen in a room, or `null` when this browser never counted them. */
export function seenReplies(conversationId: string): number | null {
  if (typeof localStorage === 'undefined') return null
  const value = Number.parseInt(localStorage.getItem(key(conversationId)) ?? '', 10)
  return Number.isNaN(value) ? null : value
}

/** Counts `replies` as seen in the room. */
export function markSeen(conversationId: string, replies: number) {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(key(conversationId), String(replies))
}

/** The replies not read yet: none in a room never counted, or when replies were taken away. */
export const unreadOf = (replies: number, seen: number | null): number =>
  seen === null ? 0 : Math.max(0, replies - seen)
