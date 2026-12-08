// The person's Connectors and the catalog of known servers (ADR 0024), as an interface shows
// them: read once, and read again after each action that changes them.

import type {
  CatalogEntryView,
  ClientFailure,
  ConnectorAccountPatchBody,
  ConnectorKeyBody,
  ConnectorPatchBody,
  ConnectorView,
  NewConnectorAccountBody,
  NewConnectorBody,
  Result,
} from '@workers-intelligence-commons/wica-client'
import { type ActionState, useAction } from './action.ts'
import { useWicaClient } from './context.ts'
import { type Resource, useResource } from './resource.ts'

/** The known servers a person connects with a sign-in and no address. */
export const useConnectorCatalog = (): Resource<readonly CatalogEntryView[]> =>
  useResource(async (client) => {
    const result = await client.connectorCatalog()
    return result.ok ? { ...result, value: result.value.entries } : result
  })

export type ConnectorsState = {
  /** The Connectors the person may use or manage, with their accounts. */
  readonly connectors: Resource<readonly ConnectorView[]>
  readonly reload: () => Promise<void>
  readonly add: ActionState<ConnectorView, [body: NewConnectorBody]>
  readonly update: ActionState<ConnectorView, [connectorId: string, body: ConnectorPatchBody]>
  readonly remove: ActionState<void, [connectorId: string]>
  readonly addAccount: ActionState<
    ConnectorView,
    [connectorId: string, body: NewConnectorAccountBody]
  >
  readonly updateAccount: ActionState<
    ConnectorView,
    [connectorId: string, accountId: string, body: ConnectorAccountPatchBody]
  >
  /** Removes an account and forgets its credential; a Connector keeps one account at least. */
  readonly removeAccount: ActionState<ConnectorView, [connectorId: string, accountId: string]>
  /** Answers the address where the person signs in, which the interface opens. */
  readonly signIn: ActionState<{ url: string }, [connectorId: string, accountId: string]>
  readonly setKey: ActionState<
    ConnectorView,
    [connectorId: string, accountId: string, body: ConnectorKeyBody]
  >
  readonly signOut: ActionState<ConnectorView, [connectorId: string, accountId: string]>
}

/** The person's Connectors, and the actions on them, each followed by a new reading. */
export function useConnectors(): ConnectorsState {
  const client = useWicaClient()
  const connectors = useResource(async (read) => {
    const result = await read.connectors()
    return result.ok ? { ...result, value: result.value.connectors } : result
  })
  const { reload } = connectors
  /** The action, with a new reading of the Connectors once it answered. */
  const reloading =
    <A, Args extends unknown[]>(action: (...args: Args) => Promise<Result<A, ClientFailure>>) =>
    async (...args: Args) => {
      const result = await action(...args)
      await reload()
      return result
    }
  return {
    connectors,
    reload,
    add: useAction(reloading(client.addConnector)),
    update: useAction(reloading(client.updateConnector)),
    remove: useAction(reloading(client.removeConnector)),
    addAccount: useAction(reloading(client.addConnectorAccount)),
    updateAccount: useAction(reloading(client.updateConnectorAccount)),
    removeAccount: useAction(reloading(client.removeConnectorAccount)),
    signIn: useAction(client.signInConnector),
    setKey: useAction(reloading(client.setConnectorKey)),
    signOut: useAction(reloading(client.signOutConnector)),
  }
}
