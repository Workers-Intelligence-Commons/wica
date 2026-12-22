// The OAuth sign-in of a Connector's account, as the MCP specification states it: Wica discovers the
// server's authorization server, registers itself there as a public client, sends the person to
// sign in with PKCE, and exchanges the code that comes back for tokens, which the secrets module
// keeps (ADR 0013). The MCP SDK's `auth` does the protocol; this file keeps what it needs between
// the two halves, and decides where each result goes. A service that accepts only a client
// registered with it signs in through the client the server's settings hold (`registered.ts`),
// and the services of a suite sign in together with one authorization (ADR 0062). Every
// request of a sign-in to a Connector reached through a machine goes through that machine, for
// the person who signs in, as the authorization lets them use it (ADR 0047).

import {
  auth,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client'
import type { Principal } from '../authz/port.ts'
import { secretWithheldReason } from '../machines/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { MasterKeyUnavailable, OAuthMaterial, Secrets } from '../secrets/port.ts'
import {
  catalogEntry,
  type CatalogSuite,
  type ConnectorClients,
  signsInRegistered,
  suiteScopes,
} from './catalog.ts'
import {
  type Connector,
  type ConnectorAccount,
  type ConnectorMachines,
  type ConnectorStore,
  credentialRef,
  machineFailureOf,
  type LabelTaken,
  type StorageUnavailable,
  type UnknownAccount,
  type UnknownConnector,
} from './port.ts'
import {
  authorizationRequest,
  carriedSecrets,
  exchangeCode,
  registeredClient,
} from './registered.ts'

/** How long a person has to come back from the authorization server. */
export const SIGN_IN_TTL_MS = 10 * 60 * 1000

/** The authorization server refused, or answered what the protocol does not allow. */
export type AuthorizationFailed = { readonly _tag: 'AuthorizationFailed'; readonly cause: unknown }
/**
 * The authorization server registered Wica with a client secret, which Wica would have to
 * keep in clear to refresh: it registers only as a public client.
 */
export type ConfidentialClient = { readonly _tag: 'ConfidentialClient' }
/** No sign-in of this person has this state: never started, already finished, or expired. */
export type UnknownSignIn = { readonly _tag: 'UnknownSignIn' }
/** The person may no longer manage the Connector. */
export type Forbidden = { readonly _tag: 'Forbidden' }

/** The service needs a registered client, and the server's settings hold none. */
export type ClientMissing = { readonly _tag: 'ClientMissing' }
/**
 * The machine the Connector is reached through did not carry a request: offline, refused to the
 * person, or unable to reach the server. `message` says which, in words for the person.
 */
export type MachineUnreachable = { readonly _tag: 'MachineUnreachable'; readonly message: string }

/**
 * The Connector goes through a machine whose person may not manage the account's credential, so
 * Wica signs nothing in through it (ADR 0054). `message` says so, in words for the person.
 */
export type Withheld = { readonly _tag: 'SecretWithheld'; readonly message: string }

export type StartFailure =
  | Withheld
  | StorageUnavailable
  | AuthorizationFailed
  | ConfidentialClient
  | ClientMissing
  | MachineUnreachable
export type FinishFailure =
  | Withheld
  | MachineUnreachable
  | StorageUnavailable
  | MasterKeyUnavailable
  | AuthorizationFailed
  | UnknownSignIn
  | Forbidden
  | UnknownConnector
  | UnknownAccount
  | LabelTaken

export type SignInDeps = {
  readonly store: Pick<ConnectorStore, 'get' | 'updateAccount' | 'putSignIn' | 'takeSignIn'>
  /** Keeps the tokens. */
  readonly secrets: Pick<Secrets, 'write' | 'remove'>
  /** The clients registered with the vendors, from the server's settings (ADR 0064). */
  readonly clients: ConnectorClients
  readonly now: () => Date
  /** Reaches the servers; the global `fetch` when absent. */
  readonly fetch?: typeof fetch
  /** Reaches the servers of the Connectors behind a machine; absent, no sign-in reaches them. */
  readonly machines?: ConnectorMachines
  /** A new random state; a random UUID when absent. */
  readonly newState?: () => string
  /** The name Wica registers under. */
  readonly clientName?: string
}

/** What the SDK reads and writes during one half of a sign-in. */
type Held = {
  client?: StoredOAuthClientInformation
  tokens?: StoredOAuthTokens
  verifier?: string
  discovery?: OAuthDiscoveryState
  target?: URL
}

function provider(
  held: Held,
  redirectUrl: string,
  clientName: string,
  state?: string,
): OAuthClientProvider {
  return {
    get redirectUrl() {
      return redirectUrl
    },
    get clientMetadata() {
      return {
        client_name: clientName,
        redirect_uris: [redirectUrl],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }
    },
    ...(state === undefined ? {} : { state: () => state }),
    clientInformation: () => held.client,
    saveClientInformation: (client) => {
      held.client = client
    },
    tokens: () => held.tokens,
    saveTokens: (tokens) => {
      held.tokens = tokens
    },
    redirectToAuthorization: (url) => {
      held.target = url
    },
    saveCodeVerifier: (verifier) => {
      held.verifier = verifier
    },
    codeVerifier: () => {
      if (held.verifier === undefined) throw new Error('no sign-in is in progress')
      return held.verifier
    },
    saveDiscoveryState: (discovery) => {
      held.discovery = discovery
    },
    discoveryState: () => held.discovery,
    invalidateCredentials: (scope) => {
      if (scope === 'all' || scope === 'client') delete held.client
      if (scope === 'all' || scope === 'tokens') delete held.tokens
      if (scope === 'all' || scope === 'verifier') delete held.verifier
      if (scope === 'all' || scope === 'discovery') delete held.discovery
    },
  }
}

/** The token endpoint the refreshes go to: the one the metadata names, or the default path. */
function tokenUrlOf(discovery: OAuthDiscoveryState | undefined): string | null {
  if (!discovery) return null
  const named = discovery.authorizationServerMetadata?.token_endpoint
  if (typeof named === 'string') return named
  return new URL('/token', discovery.authorizationServerUrl).href
}

const material = (tokens: StoredOAuthTokens, now: Date): OAuthMaterial => ({
  kind: 'oauth',
  accessToken: tokens.access_token,
  refreshToken: tokens.refresh_token ?? null,
  expiresAt:
    typeof tokens.expires_in === 'number'
      ? new Date(now.getTime() + tokens.expires_in * 1000)
      : null,
})

/**
 * What a registered sign-in keeps in place of the MCP SDK's discovery: the catalog entry, and for
 * a suite the other accounts that its tokens go to as well.
 */
type RegisteredDiscovery = {
  readonly registered: string
  readonly also?: readonly { readonly connectorId: string; readonly accountId: string }[]
}

/**
 * The accounts of the other services of a suite that one sign-in signs in together with the
 * account that starts it (ADR 0062). The authorization asks the access of the whole suite.
 */
export type SuiteSignIn = {
  readonly suite: CatalogSuite
  readonly also: readonly { readonly connector: Connector; readonly account: ConnectorAccount }[]
}

export type ConnectorSignIn = {
  /**
   * Starts the sign-in of `principal`'s person with `account` of `connector`, and returns the
   * address of the authorization server where the person signs in. On failure nothing is kept.
   */
  start(
    connector: Connector,
    account: ConnectorAccount,
    principal: Principal,
    redirectUrl: string,
    suite?: SuiteSignIn,
  ): Promise<Result<{ readonly url: string }, StartFailure>>
  /**
   * Finishes the sign-in `state` of `principal`'s person with the code the authorization server sent back:
   * the tokens go to the secrets, under the Connector's owner, and the account is ready. The
   * sign-in is used up whatever happens; a failure leaves the account as it was. `mayManage`
   * says whether the person may still manage the Connector, or `null` when the rights could not
   * be read. The accounts that a suite's sign-in also reaches are signed in after it, each one
   * apart: one that cannot be stays as it was.
   */
  finish(
    state: string,
    principal: Principal,
    code: string,
    iss: string | null,
    mayManage: (connector: Connector) => Promise<boolean | null>,
  ): Promise<Result<ConnectorAccount, FinishFailure>>
}

/** A failure of the protocol, or of the machine the request went through. */
function failed(cause: unknown): AuthorizationFailed | MachineUnreachable | Withheld {
  const machine = machineFailureOf(cause)
  if (!machine) return { _tag: 'AuthorizationFailed', cause }
  return machine.failure._tag === 'SecretWithheld'
    ? { _tag: 'SecretWithheld', message: machine.message }
    : { _tag: 'MachineUnreachable', message: machine.message }
}

/** A Connector kept with a machine, on a Wica that reaches none. */
const noMachine: MachineUnreachable = {
  _tag: 'MachineUnreachable',
  message: 'This Wica reaches no machine.',
}

export function connectorSignIn(deps: SignInDeps): ConnectorSignIn {
  const fetchFn = deps.fetch ?? globalThis.fetch
  const newState = deps.newState ?? (() => crypto.randomUUID())
  const clientName = deps.clientName ?? 'Wica'
  /**
   * How the requests of the sign-in of `account` travel: directly, or through the Connector's
   * machine, which carries the account's new credential only while its person may manage it
   * (ADR 0054).
   */
  const sendFor = (
    connector: Connector,
    account: ConnectorAccount,
    principal: Principal,
  ): typeof fetch | null => {
    if (connector.machineId === null) return fetchFn
    return deps.machines
      ? deps.machines.fetch(principal, connector.machineId, carriedSecrets(connector, [account]))
      : null
  }
  return {
    async start(connector, account, principal, redirectUrl, suite) {
      const personId = principal.personId
      const send = sendFor(connector, account, principal)
      if (send === null) return fail(noMachine)
      // A sign-in gives the account a credential, so the machine is checked before it starts, even
      // where no request goes through the machine before the code comes back (ADR 0054).
      if (connector.machineId !== null && deps.machines) {
        const checked = await deps.machines.idOf(
          principal,
          connector.machineId,
          carriedSecrets(connector, [account]),
        )
        if (!checked.ok)
          return checked.failure._tag === 'SecretWithheld'
            ? fail({
                _tag: 'SecretWithheld',
                message: secretWithheldReason(checked.failure.machine),
              })
            : fail(checked.failure)
      }
      const state = newState()
      const entry = connector.catalogId === null ? undefined : catalogEntry(connector.catalogId)
      if (signsInRegistered(entry)) {
        const client = registeredClient(deps.clients, entry)
        if (client === null) return fail({ _tag: 'ClientMissing' })
        const request = await authorizationRequest(
          suite ? { ...entry.registered, scopes: suiteScopes(suite.suite) } : entry.registered,
          client.clientId,
          redirectUrl,
          state,
        )
        const now = deps.now()
        const kept = await deps.store.putSignIn({
          state,
          connectorId: connector.id,
          accountId: account.id,
          personId,
          verifier: request.verifier,
          redirectUrl,
          serverUrl: connector.url,
          clientId: client.clientId,
          discovery: JSON.stringify({
            registered: entry.id,
            ...(suite
              ? {
                  also: suite.also.map((it) => ({
                    connectorId: it.connector.id,
                    accountId: it.account.id,
                  })),
                }
              : {}),
          } satisfies RegisteredDiscovery),
          createdAt: now,
          expiresAt: new Date(now.getTime() + SIGN_IN_TTL_MS),
        })
        return kept.ok ? ok({ url: request.url }) : kept
      }
      const held: Held = {}
      try {
        await auth(provider(held, redirectUrl, clientName, state), {
          serverUrl: connector.url,
          fetchFn: send,
        })
      } catch (cause) {
        return fail(failed(cause))
      }
      if (held.client?.client_secret !== undefined) return fail({ _tag: 'ConfidentialClient' })
      if (!held.target || !held.client || held.verifier === undefined || !held.discovery)
        return fail({
          _tag: 'AuthorizationFailed',
          cause: new Error('the authorization server sent no address to sign in at'),
        })
      const now = deps.now()
      const kept = await deps.store.putSignIn({
        state,
        connectorId: connector.id,
        accountId: account.id,
        personId,
        verifier: held.verifier,
        redirectUrl,
        serverUrl: connector.url,
        clientId: held.client.client_id,
        discovery: JSON.stringify(held.discovery),
        createdAt: now,
        expiresAt: new Date(now.getTime() + SIGN_IN_TTL_MS),
      })
      if (!kept.ok) return kept
      return ok({ url: held.target.href })
    },

    async finish(state, principal, code, iss, mayManage) {
      const personId = principal.personId
      const taken = await deps.store.takeSignIn(state, deps.now())
      if (!taken.ok) return taken
      const signIn = taken.value
      if (signIn === null || signIn.personId !== personId) return fail({ _tag: 'UnknownSignIn' })
      const found = await deps.store.get(signIn.connectorId)
      if (!found.ok) return found
      const connector = found.value
      if (connector === null)
        return fail({ _tag: 'UnknownConnector', connectorId: signIn.connectorId })
      const account = connector.accounts.find((it) => it.id === signIn.accountId)
      if (account === undefined)
        return fail({ _tag: 'UnknownAccount', accountId: signIn.accountId })
      // Tokens given for one server never go to the address the Connector moved to since.
      if (connector.url !== signIn.serverUrl) return fail({ _tag: 'UnknownSignIn' })
      const allowed = await mayManage(connector)
      if (allowed === null)
        return fail({
          _tag: 'StorageUnavailable',
          cause: new Error('the rights could not be read'),
        })
      if (!allowed) return fail({ _tag: 'Forbidden' })
      const send = sendFor(connector, account, principal)
      if (send === null) return fail(noMachine)
      const kept = JSON.parse(signIn.discovery) as OAuthDiscoveryState | RegisteredDiscovery
      if ('registered' in kept) {
        const entry = catalogEntry(kept.registered)
        if (!signsInRegistered(entry)) return fail({ _tag: 'UnknownSignIn' })
        const client = registeredClient(deps.clients, entry)
        // A client replaced since the sign-in started would not redeem its code.
        if (client === null || client.clientId !== signIn.clientId)
          return fail({ _tag: 'UnknownSignIn' })
        const tokens = await exchangeCode(
          send,
          entry.registered,
          client,
          { code, verifier: signIn.verifier, redirectUrl: signIn.redirectUrl },
          deps.now(),
        )
        if (!tokens.ok) return fail(failed(tokens.failure.cause))
        const give = async (to: Connector, target: ConnectorAccount) => {
          const written = await deps.secrets.write(credentialRef(to, target), tokens.value)
          if (!written.ok) return written
          const updated = await deps.store.updateAccount(
            target.id,
            {
              auth: 'oauth',
              status: 'ready',
              client: { tokenUrl: entry.registered.tokenUrl, clientId: client.clientId },
            },
            deps.now(),
          )
          // The account keeps no tokens it does not show as signed in with.
          if (!updated.ok) await deps.secrets.remove(credentialRef(to, target))
          return updated
        }
        const signed = await give(connector, account)
        if (!signed.ok) return signed
        for (const other of kept.also ?? []) {
          const sibling = await deps.store.get(other.connectorId)
          const target = sibling.ok
            ? sibling.value?.accounts.find((it) => it.id === other.accountId)
            : undefined
          if (!sibling.ok || !sibling.value || !target || sibling.value.machineId !== null) continue
          if ((await mayManage(sibling.value)) !== true) continue
          await give(sibling.value, target)
        }
        return signed
      }
      const discovery = kept
      // The SDK stamps a client with the authorization server that registered it, so that it is
      // never used at another one.
      const issuer = discovery.authorizationServerMetadata?.issuer
      const held: Held = {
        client: { client_id: signIn.clientId, ...(issuer === undefined ? {} : { issuer }) },
        verifier: signIn.verifier,
        discovery,
      }
      try {
        await auth(provider(held, signIn.redirectUrl, clientName), {
          serverUrl: connector.url,
          authorizationCode: code,
          ...(iss === null ? {} : { iss }),
          fetchFn: send,
        })
      } catch (cause) {
        return fail(failed(cause))
      }
      const tokenUrl = tokenUrlOf(held.discovery)
      if (!held.tokens || tokenUrl === null)
        return fail({
          _tag: 'AuthorizationFailed',
          cause: new Error('the authorization server gave no tokens'),
        })
      const now = deps.now()
      const written = await deps.secrets.write(
        credentialRef(connector, account),
        material(held.tokens, now),
      )
      if (!written.ok) return written
      return deps.store.updateAccount(
        account.id,
        {
          auth: 'oauth',
          status: 'ready',
          client: { tokenUrl, clientId: held.client?.client_id ?? signIn.clientId },
        },
        now,
      )
    },
  }
}
