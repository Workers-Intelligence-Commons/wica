import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { createContext, createElement, type ReactNode, useContext } from 'react'

const WicaContext = createContext<WicaClient | null>(null)

/** Gives the hooks below it Wica's client. */
export function WicaProvider(props: {
  readonly client: WicaClient
  readonly children?: ReactNode
}) {
  return createElement(WicaContext.Provider, { value: props.client }, props.children)
}

/** The client a `WicaProvider` above gives; a hook outside any provider is a programming error. */
export function useWicaClient(): WicaClient {
  const client = useContext(WicaContext)
  if (client === null) throw new Error('useWicaClient needs a WicaProvider above it')
  return client
}
