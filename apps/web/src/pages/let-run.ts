// The pages the person let run (ADR 0059), kept in this browser: a page that needs its scripts is
// shown without them until the person says so, and asking again at every visit would cost one
// more press each time. Only the choice is kept, never what the page holds. Pure but for the
// storage it is given.

/** Where the choices are kept in the browser. */
const KEY = 'wica:pages-let-run'

/** The most pages whose choice is kept; the oldest go first. */
export const MOST_KEPT = 200

/** What a browser's storage offers here. */
export type Kept = Pick<Storage, 'getItem' | 'setItem'>

const read = (storage: Kept): string[] => {
  try {
    const found: unknown = JSON.parse(storage.getItem(KEY) ?? '[]')
    return Array.isArray(found) ? found.filter((one) => typeof one === 'string') : []
  } catch {
    // A storage that is unreadable or holds something else keeps nothing: the page asks again.
    return []
  }
}

/** Whether the person let the page `choice` run, in an earlier visit or this one. */
export const hasLetRun = (storage: Kept | null, choice: string): boolean =>
  storage !== null && read(storage).includes(choice)

/** Keeps that the person let the page `choice` run. A storage that refuses keeps nothing. */
export function letRun(storage: Kept | null, choice: string): void {
  if (storage === null) return
  const others = read(storage).filter((one) => one !== choice)
  try {
    storage.setItem(KEY, JSON.stringify([...others, choice].slice(-MOST_KEPT)))
  } catch {
    // The page runs for now, and asks again next time.
  }
}

/** The browser's storage, or `null` where there is none (a build with no page, a private mode). */
export const browserStorage = (): Kept | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
