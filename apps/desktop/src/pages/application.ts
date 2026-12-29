// What the application gives its pages, and how a page shows what a request came to.

import { useState } from 'react'
import type { AppRequest } from '../bridge.ts'
import type { Application } from '../preload/app.ts'

export const { application } = window as unknown as { application: Application }

/** Asks one thing at a time: which one is under way, and what went wrong with the last. */
export function useAsking() {
  const [asking, setAsking] = useState<AppRequest['do'] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const ask = async (request: AppRequest) => {
    if (asking !== null) return
    setAsking(request.do)
    setProblem(null)
    try {
      setProblem((await application.ask(request)).problem)
    } finally {
      setAsking(null)
    }
  }
  return { ask, asking, problem }
}
