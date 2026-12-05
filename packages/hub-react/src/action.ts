import type { ClientFailure, Result } from '@workers-intelligence-commons/wica-hub-client'
import { useCallback, useRef, useState } from 'react'

export type ActionState<A, Args extends unknown[]> = {
  /** Runs the action; resolves with its result, which `failure` also holds when it failed. */
  readonly run: (...args: Args) => Promise<Result<A, ClientFailure>>
  /** How many runs have not answered yet. */
  readonly pending: number
  /** The failure of the last run that answered, `null` when it succeeded. */
  readonly failure: ClientFailure | null
}

/** An action of the client, with what an interface shows while it runs and after it failed. */
export function useAction<A, Args extends unknown[]>(
  action: (...args: Args) => Promise<Result<A, ClientFailure>>,
): ActionState<A, Args> {
  const [pending, setPending] = useState(0)
  const [failure, setFailure] = useState<ClientFailure | null>(null)
  const latest = useRef(action)
  latest.current = action
  const run = useCallback(async (...args: Args) => {
    setPending((n) => n + 1)
    try {
      const result = await latest.current(...args)
      setFailure(result.ok ? null : result.failure)
      return result
    } finally {
      setPending((n) => n - 1)
    }
  }, [])
  return { run, pending, failure }
}
