// The contract of the connectors module: the remote MCP servers a person or an organization
// connects (ADR 0017), each with an owner and a visibility (ADR 0004), whose credential the secrets
// module holds (ADR 0013), and whose tools reach the agents the authorization allows (ADR 0020).

import type { Resource } from '../authz/port.ts'
import type { Owner as SecretOwner, SecretRef } from '../secrets/port.ts'
import type { Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'

/** The name of a Connector, which prefixes its tools as `<name>__<tool>`. */
export const CONNECTOR_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

/**
 * How the hub authenticates to the server: not at all, with a key the person gave, or with the
 * OAuth tokens of a sign-in.
 */
export type ConnectorAuth = 'none' | 'key' | 'oauth'

/**
 * `ready`: the hub can call the server. `sign-in`: the server needs a credential the hub does not
 * hold, or one the provider refused, so the Connector gives no tool until someone signs in again.
 */
export type ConnectorStatus = 'ready' | 'sign-in'

/** The OAuth client the hub registered with the server's authorization server, to refresh. */
export type ConnectorClient = {
  readonly tokenUrl: string
  readonly clientId: string
}

export type Connector = {
  readonly id: string
  readonly name: string
  /** The address of the server, over the Streamable HTTP transport. */
  readonly url: string
  readonly placement: Placement
  readonly auth: ConnectorAuth
  readonly status: ConnectorStatus
  /** Set once an OAuth sign-in succeeded. */
  readonly client: ConnectorClient | null
  /** The person who added it. */
  readonly createdBy: string
  readonly createdAt: Date
  /** Changes at every write, so a process that holds a connection sees that it is outdated. */
  readonly updatedAt: Date
}

/** A Connector as the authorization sees it: its owner and its visibility. */
export function connectorResource(connector: Pick<Connector, 'id' | 'placement'>): Resource {
  return { kind: 'connector', id: connector.id, placement: connector.placement }
}

/** The owner of a Connector's credential: the Connector's owner, in the secrets' terms. */
export function credentialRef(connector: Pick<Connector, 'id' | 'placement'>): SecretRef {
  const { owner } = connector.placement
  const secretOwner: SecretOwner =
    owner.kind === 'person'
      ? { kind: 'person', id: owner.personId }
      : owner.kind === 'organization'
        ? { kind: 'organization', id: owner.organizationId }
        : { kind: 'instance' }
  return { owner: secretOwner, name: `connector:${connector.id}` }
}

/** What can change on a Connector; absent fields stay as they are. */
export type ConnectorPatch = {
  readonly name?: string
  readonly url?: string
  readonly placement?: Placement
  readonly auth?: ConnectorAuth
  readonly status?: ConnectorStatus
  readonly client?: ConnectorClient | null
}

/**
 * An OAuth sign-in between the hub sending the person to the authorization server and the server
 * sending them back. `state` is the random value the server returns, and names the sign-in.
 */
export type PendingSignIn = {
  readonly state: string
  readonly connectorId: string
  /** The person who started it, the only one who may finish it. */
  readonly personId: string
  /** The PKCE verifier, useless without the code the server sends back to the person. */
  readonly verifier: string
  readonly redirectUrl: string
  /**
   * The Connector's address when the sign-in started: the tokens are for that server, so a
   * sign-in whose Connector moved since does not finish.
   */
  readonly serverUrl: string
  /** The public client the hub registered, without a secret. */
  readonly clientId: string
  /** What the hub learnt of the authorization server, as the MCP SDK keeps it, in JSON. */
  readonly discovery: string
  readonly createdAt: Date
  readonly expiresAt: Date
}

/** Where to look for the Connectors a person may see: theirs, their organizations', the instance's. */
export type Audience = {
  readonly personId: string
  readonly organizationIds: readonly string[]
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
/** Another Connector of the same owner has this name. */
export type NameTaken = { readonly _tag: 'NameTaken'; readonly name: string }
export type UnknownConnector = { readonly _tag: 'UnknownConnector'; readonly connectorId: string }

export type ConnectorStoreFailure = StorageUnavailable | NameTaken | UnknownConnector

/**
 * Storage of Connectors and of the OAuth sign-ins in progress. On failure nothing has changed.
 */
export interface ConnectorStore {
  /** Fails with `NameTaken` when the owner already has a Connector of this name. */
  create(connector: Connector): Promise<Result<Connector, StorageUnavailable | NameTaken>>
  /** The Connector, or `null` when there is none with this id. */
  get(id: string): Promise<Result<Connector | null, StorageUnavailable>>
  /**
   * Changes the Connector and sets its `updatedAt` to `at`. Fails with `UnknownConnector` when it
   * does not exist, and with `NameTaken` when its owner has another one of the new name.
   */
  update(
    id: string,
    patch: ConnectorPatch,
    at: Date,
  ): Promise<Result<Connector, ConnectorStoreFailure>>
  /** Removes the Connector and its pending sign-ins; `false` when there was none. */
  remove(id: string): Promise<Result<boolean, StorageUnavailable>>
  /**
   * The Connectors `audience` may see by their placement: owned by the person, owned by or shared
   * with one of the organizations, or shared with the instance. Ordered by name, then id.
   */
  visibleTo(audience: Audience): Promise<Result<readonly Connector[], StorageUnavailable>>

  /** Keeps a sign-in until it is taken or expires. */
  putSignIn(signIn: PendingSignIn): Promise<Result<void, StorageUnavailable>>
  /**
   * Removes and returns the sign-in named `state`, as one step, so it is finished once; `null`
   * when there is none, or when it expired before `now`.
   */
  takeSignIn(state: string, now: Date): Promise<Result<PendingSignIn | null, StorageUnavailable>>
}
