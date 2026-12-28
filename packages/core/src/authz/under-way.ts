// What is under way keeps its right to be (ADR 0082). A stream that is open and a call that runs
// began when someone could do them; each asks again as soon as that person's rights change, on
// every process of the server, and stops when the answer is no.

import type { Wake } from '../sync/port.ts'

/** Wakes what is under way for one person: a stream that is open, a call that runs. */
export const rightsStream = (personId: string): string => `rights:${personId}`

/** Wakes every call that runs, as when a thing many people use is shared otherwise. */
export const THINGS_RIGHTS = 'rights'

/** How often a call that runs asks by itself, in case a wake event was lost. */
const AGAIN_MS = 30_000

/**
 * Does `work` for `personId` while `may` says yes. When it says no, the signal `work` was given
 * aborts and the answer is `lost`, whether `work` listens to it or not. Rights that cannot be read
 * now stop nothing: they are asked again a moment later.
 */
export type WhileAllowed = <A>(
  personId: string,
  may: () => Promise<boolean | null>,
  signal: AbortSignal | undefined,
  work: (signal: AbortSignal) => Promise<A>,
) => Promise<{ readonly kind: 'done'; readonly value: A } | { readonly kind: 'lost' }>

export function whileAllowed(wake: Wake, againMs = AGAIN_MS): WhileAllowed {
  return async (personId, may, signal, work) => {
    const lost = new AbortController()
    const both = signal ? AbortSignal.any([signal, lost.signal]) : lost.signal
    const ended = new Promise<{ readonly kind: 'lost' }>((resolve) => {
      lost.signal.addEventListener('abort', () => resolve({ kind: 'lost' }), { once: true })
    })
    const ask = () =>
      void may()
        .then((allowed) => (allowed === false ? lost.abort() : undefined))
        .catch(() => undefined)
    const unlisten = [rightsStream(personId), THINGS_RIGHTS].map((stream) =>
      wake.listen(stream, (event) => (event.kind === 'rights' ? ask() : undefined)),
    )
    const asking = setInterval(ask, againMs)
    ;(asking as { unref?: () => void }).unref?.()
    try {
      return await Promise.race([
        work(both).then((value) => ({ kind: 'done', value }) as const),
        ended,
      ])
    } finally {
      clearInterval(asking)
      for (const stop of unlisten) stop()
    }
  }
}
