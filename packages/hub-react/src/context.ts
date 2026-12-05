import type { HubClient } from '@workers-intelligence-commons/wica-hub-client'
import { createContext, createElement, type ReactNode, useContext } from 'react'

const HubContext = createContext<HubClient | null>(null)

/** Gives the hooks below it the hub's client. */
export function HubProvider(props: { readonly client: HubClient; readonly children?: ReactNode }) {
  return createElement(HubContext.Provider, { value: props.client }, props.children)
}

/** The client a `HubProvider` above gives; a hook outside any provider is a programming error. */
export function useHubClient(): HubClient {
  const client = useContext(HubContext)
  if (client === null) throw new Error('useHubClient needs a HubProvider above it')
  return client
}
