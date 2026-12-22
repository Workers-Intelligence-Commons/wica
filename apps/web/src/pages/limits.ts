// What a page may do without the person (ADR 0059): one message to its Wicamarade each time the
// person acts in it, so a page cannot make a Wicamarade reply again and again; calls the rules allow
// up to a set number before the person acts; and a call that needs the person's agreement only
// after they acted, so a page cannot cover them with requests. Whether the person acts now is the
// browser's own word: a click or a key in the frame activates the page that holds it, and a page
// cannot fake it.

/** The calls a page makes on its own, before the person acts in it. */
export const FREE_CALLS = 20

export type PageLimits = {
  /** Whether a call may go: `acted` when the person acts now, which an agreement needs. */
  readonly call: () => { readonly acted: boolean; readonly allowed: boolean }
  /** Whether a message may go now; it counts as the message of this act. */
  readonly message: () => boolean
}

/** The limits of one showing of a page; `acting` tells whether the person acts in Wica now. */
export function pageLimits(acting: () => boolean, freeCalls = FREE_CALLS): PageLimits {
  let free = freeCalls
  let messaged = false
  /** Whether the person acts now; once an act ends, the next one may send a message again. */
  const acts = () => {
    const now = acting()
    if (!now) messaged = false
    return now
  }
  return {
    call() {
      if (acts()) return { acted: true, allowed: true }
      free -= 1
      return { acted: false, allowed: free >= 0 }
    },
    message() {
      if (!acts() || messaged) return false
      messaged = true
      return true
    },
  }
}

/** Whether the person acts in this page of Wica now, frames included, as the browser says it. */
export const browserActivation = (): boolean =>
  (navigator as { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? false
