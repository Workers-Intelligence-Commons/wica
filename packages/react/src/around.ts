import type { AroundView } from '@workers-intelligence-commons/wica-client'
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useWicaClient } from './context.ts'

export type Around = {
  /** Everyone and everything of others around the person; `null` until Wica said it. */
  readonly around: AroundView | null
  /** Reads it again, such as after a change the person made. */
  readonly reload: () => Promise<void>
}

const AroundContext = createContext<Around>({ around: null, reload: async () => {} })

/** How often it is read while a room is shared: no stream tells one person what others do. */
const SHARED_MS = 5000
/** How often otherwise, for the request of someone who wants to be a contact. */
const ALONE_MS = 20_000

/** Reads what others have with the person, and keeps it current while the page is in sight. */
export function AroundProvider(props: { readonly children?: ReactNode }) {
  const client = useWicaClient()
  const [around, setAround] = useState<AroundView | null>(null)
  const kept = useRef('')
  const generation = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++generation.current
    const read = await client.around()
    if (mine !== generation.current || !read.ok) return
    // Most reads say the same, which draws nothing again.
    const text = JSON.stringify(read.value)
    if (text === kept.current) return
    kept.current = text
    setAround(read.value)
  }, [client])
  const every = around !== null && around.rooms.length > 0 ? SHARED_MS : ALONE_MS
  useEffect(() => {
    void reload()
  }, [reload])
  useEffect(() => {
    const inSight = () => typeof document === 'undefined' || document.visibilityState === 'visible'
    const read = () => {
      if (inSight()) void reload()
    }
    const timer = setInterval(read, every)
    const unsubscribe = client.connection.subscribe(() => {
      if (client.connection.status() === 'ok' && kept.current === '') read()
    })
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', read)
    return () => {
      clearInterval(timer)
      unsubscribe()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', read)
    }
  }, [client, reload, every])
  const value = useMemo(() => ({ around, reload }), [around, reload])
  return createElement(AroundContext.Provider, { value }, props.children)
}

/** What others have with the person, as the `AroundProvider` above read it last. */
export const useAround = (): Around => useContext(AroundContext)
