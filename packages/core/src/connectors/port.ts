// The contract of the connectors module: the remote MCP servers a person or an organization
// connects (ADR 0017), each with an owner and a visibility (ADR 0004) and one account or more on
// its server (ADR 0024), whose credentials the secrets module holds (ADR 0013), and whose tools
// reach the agents the authorization allows (ADR 0020).

import { placed, type Principal } from '../authz/port.ts'
import { MachineFetchError, type SecretWithheld } from '../machines/port.ts'
import type { SecretRef } from '../secrets/port.ts'
import type { Audience, Placement, Visibility } from '../orgs/port.ts'
import type { Result } from '../result.ts'

/**
 * The name of a Connector, unique among its owner's Connectors, and the label of an account,
 * unique among its Connector's accounts. Neither holds an underscore, so the prefix of an
 * account's tools, `<name>_<label>`, or `<name>` when the label is the name, names one account.
 */
export const CONNECTOR_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

/**
 * How Wica authenticates to the server with an account: not at all, with a key the person gave,
 * or with the OAuth tokens of a sign-in.
 */
export type ConnectorAuth = 'none' | 'key' | 'oauth'

/**
 * `ready`: Wica can call the server with the account. `sign-in`: the account needs a credential
 * Wica does not hold, or one the provider refused, so it gives no tool until someone signs in
 * again.
 */
export type ConnectorStatus = 'ready' | 'sign-in'

/** The OAuth client Wica registered with the server's authorization server, to refresh. */
export type ConnectorClient = {
  readonly tokenUrl: string
  readonly clientId: string
}

/**
 * One account on a Connector's server (ADR 0024), with its own credential, kept as a secret, and
 * its own label, which names the account's tools for the agents.
 */
export type ConnectorAccount = {
  readonly id: string
  readonly connectorId: string
  readonly label: string
  readonly auth: ConnectorAuth
  readonly status: ConnectorStatus
  /** Set once an OAuth sign-in succeeded. */
  readonly client: ConnectorClient | null
  /** The person who added it. */
  /** `null` once they are gone. */
  readonly createdBy: string | null
  readonly createdAt: Date
  /** Changes at every write, so a process that holds a connection sees that it is outdated. */
  readonly updatedAt: Date
}

export type Connector = {
  readonly id: string
  readonly name: string
  /** The address of the server, over the Streamable HTTP transport. */
  readonly url: string
  /** The catalog entry it was made from (`catalog.ts`), or `null` for a server added by address. */
  readonly catalogId: string | null
  /**
   * The machine every HTTP request of the Connector goes through (ADR 0047), by its identifier,
   * never its name: the one its adder named among the machines they may use. `null` when Wica
   * reaches the server directly.
   */
  readonly machineId: string | null
  readonly placement: Placement
  /** One account or more, oldest first. */
  readonly accounts: readonly ConnectorAccount[]
  /** The person who added it. */
  /** `null` once they are gone. */
  readonly createdBy: string | null
  readonly createdAt: Date
  /** Changes at every write of the Connector itself, such as a new address. */
  readonly updatedAt: Date
}

/**
 * How the Connectors reach the machines their requests go through (ADR 0047), for a principal the
 * authorization lets use them or not. A request that carries secrets goes only through the machine
 * of a person who may manage them (ADR 0054).
 */
export type ConnectorMachines = {
  /**
   * Sends requests that carry the secrets of `carried` through the machine of identifier
   * `machineId`, never one named so, for `principal`. Each request asks the authorization again,
   * for the principal and for the machine's person; a refusal or an offline machine rejects with a
   * `MachineFetchError`.
   */
  readonly fetch: (
    principal: Principal,
    machineId: string,
    carried?: readonly SecretRef[],
  ) => typeof fetch
  /**
   * The identifier of the machine `principal` names by `machine`, its identifier or a name, when
   * `principal` may use it and it forwards requests; `null` otherwise; `SecretWithheld` when the
   * machine's person may not use one of the secrets of `carried`.
   */
  readonly idOf: (
    principal: Principal,
    machine: string,
    carried?: readonly SecretRef[],
  ) => Promise<Result<string | null, StorageUnavailable | SecretWithheld>>
}

/** The failure of a machine that a request went through, in `error` or among its causes. */
export function machineFailureOf(error: unknown): MachineFetchError | null {
  for (let at = error, depth = 0; at instanceof Error && depth < 8; depth++) {
    if (at instanceof MachineFetchError) return at
    at = at.cause
  }
  return null
}

/** A Connector as the authorization sees it: its owner and its visibility. */
export const connectorResource = (
  connector: Pick<Connector, 'id' | 'placement'>,
): ReturnType<typeof placed> => placed('connector', connector.id, connector.placement)

/**
 * Where an account's credential is kept: under the Connector's owner, in the secrets' terms. The
 * name holds the account's id. The account a Connector got when Connectors began to hold several
 * has the Connector's id, so the credential it had keeps its name.
 */
export function credentialRef(
  connector: Pick<Connector, 'placement'>,
  account: Pick<ConnectorAccount, 'id'>,
): SecretRef {
  return { owner: connector.placement.owner, name: `connector:${account.id}` }
}

/** What can change on a Connector; absent fields stay as they are. Its owner never changes. */
export type ConnectorPatch = {
  readonly name?: string
  readonly url?: string
  /** The machine to go through, by its identifier, or `null` to reach the server directly. */
  readonly machineId?: string | null
  readonly visibility?: Visibility
  /** Who changes it, which an access it gives says. */
  readonly by?: string
}

/** What can change on an account; absent fields stay as they are. */
export type AccountPatch = {
  readonly label?: string
  readonly auth?: ConnectorAuth
  readonly status?: ConnectorStatus
  readonly client?: ConnectorClient | null
}

/**
 * An OAuth sign-in between Wica sending the person to the authorization server and the server
 * sending them back. `state` is the random value the server returns, and names the sign-in.
 */
export type PendingSignIn = {
  readonly state: string
  readonly connectorId: string
  /** The account that signs in. */
  readonly accountId: string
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
  /** The public client Wica registered, without a secret. */
  readonly clientId: string
  /** What Wica learnt of the authorization server, as the MCP SDK keeps it, in JSON. */
  readonly discovery: string
  readonly createdAt: Date
  readonly expiresAt: Date
}

export type { Audience }

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
/** Another Connector of the same owner has this name. */
export type NameTaken = { readonly _tag: 'NameTaken'; readonly name: string }
export type UnknownConnector = { readonly _tag: 'UnknownConnector'; readonly connectorId: string }
/** Another account of the same Connector has this label. */
export type LabelTaken = { readonly _tag: 'LabelTaken'; readonly label: string }
export type UnknownAccount = { readonly _tag: 'UnknownAccount'; readonly accountId: string }
/** The account is the only one of its Connector. */
export type LastAccount = { readonly _tag: 'LastAccount'; readonly accountId: string }

export type ConnectorStoreFailure = StorageUnavailable | NameTaken | UnknownConnector
export type AccountStoreFailure = StorageUnavailable | LabelTaken | UnknownAccount

/**
 * Storage of Connectors, their accounts, and the OAuth sign-ins in progress. On failure nothing
 * has changed.
 */
export interface ConnectorStore {
  /**
   * Keeps the Connector with its accounts, of which it has one at least. Fails with `NameTaken`
   * when the owner already has a Connector of this name, and with `LabelTaken` when one of its
   * accounts has a label another of its accounts holds.
   */
  create(
    connector: Connector,
  ): Promise<Result<Connector, StorageUnavailable | NameTaken | LabelTaken>>
  /** The Connector with its accounts, or `null` when there is none with this id. */
  get(id: string): Promise<Result<Connector | null, StorageUnavailable>>
  /**
   * Changes the Connector and sets its `updatedAt` to `at`; its accounts stay as they are. Fails
   * with `UnknownConnector` when it does not exist, and with `NameTaken` when its owner has another
   * one of the new name.
   */
  update(
    id: string,
    patch: ConnectorPatch,
    at: Date,
  ): Promise<Result<Connector, ConnectorStoreFailure>>
  /** Removes the Connector, its accounts and their pending sign-ins; `false` when there was none. */
  remove(id: string): Promise<Result<boolean, StorageUnavailable>>
  /**
   * The Connectors `audience` may see by their placement: owned by the person, owned by or shared
   * with one of the organizations, or shared with the instance. Ordered by name, then id.
   */
  visibleTo(audience: Audience): Promise<Result<readonly Connector[], StorageUnavailable>>

  /**
   * Adds an account to its Connector. Fails with `UnknownConnector` when the Connector does not
   * exist, and with `LabelTaken` when another account of the Connector has the label.
   */
  addAccount(
    account: ConnectorAccount,
  ): Promise<Result<ConnectorAccount, StorageUnavailable | LabelTaken | UnknownConnector>>
  /**
   * Changes the account and sets its `updatedAt` to `at`. Fails with `UnknownAccount` when it does
   * not exist, and with `LabelTaken` when another account of its Connector has the new label.
   */
  updateAccount(
    id: string,
    patch: AccountPatch,
    at: Date,
  ): Promise<Result<ConnectorAccount, AccountStoreFailure>>
  /**
   * Removes the account and its pending sign-ins; `false` when there was none. Fails with
   * `LastAccount` when it is the only account of its Connector, which keeps one at least.
   */
  removeAccount(id: string): Promise<Result<boolean, StorageUnavailable | LastAccount>>

  /** Keeps a sign-in until it is taken or expires. */
  putSignIn(signIn: PendingSignIn): Promise<Result<void, StorageUnavailable>>
  /**
   * Removes and returns the sign-in named `state`, as one step, so it is finished once; `null`
   * when there is none, or when it expired before `now`.
   */
  takeSignIn(state: string, now: Date): Promise<Result<PendingSignIn | null, StorageUnavailable>>
}
