import type { ClientFailure, ClientResult } from '@workers-intelligence-commons/wica-client'
import { Notice, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { Failure } from '../ui/kit.tsx'

export type Loaded<A> =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly value: A }
  | { readonly state: 'failed'; readonly failure: ClientFailure }

/** What `read` answers, read when the component appears and again on `reload`. */
export function useLoad<A>(read: () => ClientResult<A>): [Loaded<A>, () => Promise<void>] {
  const [loaded, setLoaded] = useState<Loaded<A>>({ state: 'loading' })
  const reload = useCallback(async () => {
    const result = await read()
    setLoaded(
      result.ok
        ? { state: 'ready', value: result.value }
        : { state: 'failed', failure: result.failure },
    )
    // `read` is a method of the client, the same for the life of the page.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    void reload()
  }, [reload])
  return [loaded, reload]
}

/** Shows a section once loaded; a server that does not run the feature says so. */
export function Shown<A>(props: {
  readonly loaded: Loaded<A>
  readonly label: string
  readonly children: (value: A) => ReactNode
}) {
  const { loaded } = props
  if (loaded.state === 'loading') return <Skeleton lines={3} label={props.label} />
  if (loaded.state === 'ready') return <>{props.children(loaded.value)}</>
  if (
    loaded.failure._tag === 'NotOffered' ||
    (loaded.failure._tag === 'UnexpectedResponse' && loaded.failure.status === 404)
  )
    return (
      <Notice title="Not on this server">
        This server does not run this. Its operator can turn it on.
      </Notice>
    )
  return <Failure>{describe(loaded.failure)}</Failure>
}
