// Which control of a place is at work: the one pressed shows that it took (the design system's
// `busy`), and the others wait, so that two answers never leave together.

import { useState } from 'react'

export type Busy<K extends string = string> = {
  /** Whether anything is under way: the other controls are disabled meanwhile. */
  readonly any: boolean
  /** Whether what `key` was pressed for is under way. */
  readonly on: (key: K) => boolean
  readonly run: (key: K, work: () => Promise<unknown>) => Promise<void>
}

export function useBusy<K extends string = string>(): Busy<K> {
  const [now, setNow] = useState<K | null>(null)
  return {
    any: now !== null,
    on: (key) => now === key,
    run: async (key, work) => {
      setNow(key)
      try {
        await work()
      } finally {
        setNow(null)
      }
    },
  }
}
