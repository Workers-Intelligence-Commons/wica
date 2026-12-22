// What a person does with Connectors (ADR 0017, 0024, 0056): read the catalog of known servers, list
// the Connectors they may use, add theirs or their organization's from the catalog or by address,
// add accounts to them, sign each account in with OAuth or a key, and remove them. The
// administrators of this Wica give the clients of the services that accept only a registered one.
// Every service asks the authorization first (ADR 0020), and a secret goes in and never comes back
// (ADR 0013). A Connector may be reached through a machine its adder may use, which Wica finds once
// and keeps by its identifier (ADR 0047); it is checked again at every change, with the credentials
// the Connector's requests would carry through it (ADR 0054).

import {
  apiPaths,
  type CatalogEntryView,
  type ConnectorClientView,
  type ConnectorAccountView,
  type ConnectorPatchBody,
  type ConnectorView,
  type OwnerView,
  type VisibilityView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  type Authorization,
  type KindRights,
  ownerFromView,
  ownerResource,
  ownerView,
  type Principal,
  readOwner,
  readVisibility,
  rightsOf,
} from '../authz/port.ts'
import { type OrgStore, ownVisibility, type Placement } from '../orgs/port.ts'
import { secretWithheldReason } from '../machines/port.ts'
import type { SecretRef, Secrets } from '../secrets/port.ts'
import {
  type Input,
  isRecord,
  NOTHING,
  object,
  OWNER_INPUT,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  VISIBILITY_INPUT,
  Waiting,
} from '../services/port.ts'
import {
  type CatalogEntry,
  catalogEntry,
  CONNECTOR_CATALOG,
  connectable,
  REGISTERED_SERVICES,
  signsInRegistered,
} from './catalog.ts'
import {
  type AccountStoreFailure,
  CONNECTOR_NAME,
  type Connector,
  type ConnectorAccount,
  type ConnectorMachines,
  type ConnectorStore,
  type ConnectorStoreFailure,
  connectorResource,
  credentialRef,
  type LabelTaken,
  type LastAccount,
} from './port.ts'
import {
  carriedSecrets,
  clientMaterial,
  credentialed,
  registeredClientRef,
  registeredServices,
} from './registered.ts'
import type { ConnectorSignIn } from './sign-in.ts'

export type ConnectorServicesOptions = {
  readonly authorization: Authorization
  readonly store: ConnectorStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  /** Absent, Connectors work without a credential only, and signing in is not offered. */
  readonly secrets?: Pick<Secrets, 'write' | 'remove' | 'list'>
  readonly signIn?: ConnectorSignIn
  readonly now: () => Date
  readonly newId: () => string
  /**
   * Which server addresses people may connect directly; only `https:` ones when absent. A server
   * reached through a machine may have any `http:` or `https:` address, since the machine's
   * settings decide where it forwards (ADR 0047).
   */
  readonly allow?: (url: URL) => boolean
  /** Reaches the machines a Connector may go through; absent, none may. */
  readonly machines?: Pick<ConnectorMachines, 'idOf'>
  /**
   * Names no Connector may take: the prefixes of Wica's own tool sources, whose tools the
   * Connector's first account would pass for, permission rules included.
   */
  readonly reservedNames?: readonly string[]
  /** The name of an agent, or `null` for a conversation that has none. */
  readonly agentName: (agentId: string) => Promise<string | null>
}

/** The actions on Connectors, and how the API names one it does not find. */
const CONNECTORS: KindRights = {
  use: 'connector.use',
  manage: 'connector.manage',
  unknown: 'UnknownConnector',
}

const KEY_MAX = 10_000
/** A value given in a field: some text, not too long. */
const isValue = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= KEY_MAX
const RESERVED = 'Wica names its own tools with this name.'
/** Why Wica refuses a catalog entry none of whose sign-ins it offers yet. */
const UNAVAILABLE = 'Wica cannot connect this service yet.'
const LABEL_TAKEN = 'Another account has this label.'

const isName = (value: unknown): value is string =>
  typeof value === 'string' && CONNECTOR_NAME.test(value)

/** A new Connector as the request gives it: the server from the catalog or by its address. */
type NewConnector = {
  readonly server: { readonly entry: CatalogEntry } | { readonly url: string }
  readonly name: string
  readonly label: string
  /** The machine to go through, as the person named it. */
  readonly machine?: string
  readonly owner?: OwnerView
  readonly visibility?: VisibilityView
}

const isMachine = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= 200

/** The new Connector, `null` for a body of the wrong shape, or `'unknown'` for an unknown entry. */
function readNew(value: unknown): NewConnector | null | 'unknown' {
  if (!isRecord(value)) return null
  if (value.name !== undefined && !isName(value.name)) return null
  if (value.label !== undefined && !isName(value.label)) return null
  if (value.machine !== undefined && !isMachine(value.machine)) return null
  const owner = value.owner === undefined ? undefined : readOwner(value.owner)
  const visibility = value.visibility === undefined ? undefined : readVisibility(value.visibility)
  if (owner === null || visibility === null) return null
  let server: NewConnector['server']
  let name: string
  if (value.catalogId !== undefined) {
    if (typeof value.catalogId !== 'string' || value.url !== undefined) return null
    const entry = catalogEntry(value.catalogId)
    if (entry === undefined) return 'unknown'
    server = { entry }
    name = (value.name as string | undefined) ?? entry.id
  } else {
    if (typeof value.url !== 'string' || value.name === undefined) return null
    server = { url: value.url }
    name = value.name as string
  }
  return {
    server,
    name,
    label: (value.label as string | undefined) ?? name,
    ...(value.machine === undefined ? {} : { machine: value.machine as string }),
    ...(owner ? { owner } : {}),
    ...(visibility ? { visibility } : {}),
  }
}

function readPatch(value: unknown): ConnectorPatchBody | null {
  if (!isRecord(value)) return null
  if (value.name !== undefined && !isName(value.name)) return null
  if (value.url !== undefined && typeof value.url !== 'string') return null
  if (value.machine !== undefined && value.machine !== null && !isMachine(value.machine))
    return null
  const visibility = value.visibility === undefined ? undefined : readVisibility(value.visibility)
  if (visibility === null) return null
  return {
    ...(value.name === undefined ? {} : { name: value.name as string }),
    ...(value.url === undefined ? {} : { url: value.url as string }),
    ...(value.machine === undefined ? {} : { machine: value.machine as string | null }),
    ...(visibility ? { visibility } : {}),
  }
}

/** The label of a body `{ label }`, or `null` when it has none of the right shape. */
const readLabel = (value: unknown): string | null =>
  isRecord(value) && isName(value.label) ? value.label : null

const accountView = (account: ConnectorAccount): ConnectorAccountView => ({
  id: account.id,
  label: account.label,
  auth: account.auth,
  status: account.status,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
})

export const connectorView = (connector: Connector, manage: boolean): ConnectorView => ({
  id: connector.id,
  name: connector.name,
  url: connector.url,
  catalogId: connector.catalogId,
  machine: connector.machineId,
  owner: ownerView(connector.placement.owner),
  visibility: connector.placement.visibility,
  accounts: connector.accounts.map(accountView),
  manage,
  createdAt: connector.createdAt.toISOString(),
  updatedAt: connector.updatedAt.toISOString(),
})

const catalogView = (entry: CatalogEntry, registered: ReadonlySet<string>): CatalogEntryView => ({
  id: entry.id,
  name: entry.name,
  description: entry.description,
  url: entry.url,
  signIn: entry.signIn,
  available: connectable(entry, registered),
  logo: entry.logo,
  documentation: entry.documentation,
})

/** Whether the server needs a credential: a known one always does; another one, once it did. */
const needsCredential = (connector: Pick<Connector, 'catalogId' | 'accounts'>) =>
  connector.catalogId !== null || connector.accounts.some((account) => account.auth !== 'none')

const storeRefusal = (
  failure: ConnectorStoreFailure | AccountStoreFailure | LabelTaken | LastAccount,
): Refusal => {
  switch (failure._tag) {
    case 'NameTaken':
      return new Refusal('NameTaken')
    case 'LabelTaken':
      return new Refusal('NameTaken', LABEL_TAKEN)
    case 'UnknownConnector':
      return new Refusal('UnknownConnector')
    case 'UnknownAccount':
      return new Refusal('UnknownAccount')
    case 'LastAccount':
      return new Refusal('LastAccount')
    case 'StorageUnavailable':
      return new Refusal('StorageUnavailable')
  }
}

/** Where an address leads, as the person reads it. */
const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : quoted(url))

/** The field in which the person gives a key, which no agent sees. */
const KEY_FIELD = { name: 'value', label: 'Key' } as const

const CONNECTOR_ID = text('The id of the Connector, from list_connectors.')
const ACCOUNT_ID = text("The id of the account, from the Connector's accounts.")
const LABEL = text('A short label of lowercase letters, digits and dashes, such as work.')
/** The known service a Connector reaches, if it is one. */
const entryOf = (connector: Connector) =>
  connector.catalogId === null ? undefined : catalogEntry(connector.catalogId)

/** What an account's sign-in or key still waits for, kept while the person is away. */
type Pending = {
  readonly connector: string
  readonly account: string
  /** A server added by its address may work without a sign-in: the caller asked for one. */
  readonly asked?: boolean
}
const isPending = (state: unknown): state is Pending =>
  isRecord(state) && typeof state.connector === 'string' && typeof state.account === 'string'

export function connectorServices(options: ConnectorServicesOptions): readonly Service[] {
  const { authorization, store, orgs, secrets, signIn, now } = options
  const allow = options.allow ?? ((url: URL) => url.protocol === 'https:')
  const reserved = new Set(options.reservedNames ?? [])
  const { may, deny, managed: managedBy, usable, placementRefusal } = rightsOf(authorization, orgs)

  /**
   * The address, when people may connect it: directly, as this Wica allows, or through a machine,
   * whose settings decide.
   */
  const address = (given: string, throughMachine: boolean): string | null => {
    try {
      const url = new URL(given)
      const web = url.protocol === 'https:' || url.protocol === 'http:'
      return (throughMachine ? web : allow(url)) ? url.href : null
    } catch {
      return null
    }
  }

  /**
   * The identifier of the machine the principal names, among those it may use, found now: Wica
   * keeps it, and never looks the name up again. The refusal when it names none, or when the
   * machine's person may not manage a secret of `carried`, which the requests would carry through it
   * (ADR 0054).
   */
  const machineNamed = async (
    principal: Principal,
    machine: string,
    carried: readonly SecretRef[],
  ): Promise<string | Refusal> => {
    const refused = () =>
      new Refusal('UnknownMachine', `You have no machine ${machine} that you may use.`)
    if (!options.machines) return refused()
    const found = await options.machines.idOf(principal, machine.trim(), carried)
    if (!found.ok)
      return found.failure._tag === 'SecretWithheld'
        ? new Refusal('SecretWithheld', secretWithheldReason(found.failure.machine))
        : new Refusal('StorageUnavailable')
    return found.value ?? refused()
  }

  /** The Connector the input names once the caller may manage it, or the refusal. */
  const managed = ({ principal }: ServiceCall, input: Input): Promise<Connector | Refusal> =>
    managedBy(
      principal,
      CONNECTORS,
      () => store.get(typeof input.connector === 'string' ? input.connector : ''),
      connectorResource,
    )

  /** The managed Connector and its account the input names, or the refusal. */
  const managedAccount = async (
    call: ServiceCall,
    input: Input,
  ): Promise<{ connector: Connector; account: ConnectorAccount } | Refusal> => {
    const connector = await managed(call, input)
    if (connector instanceof Refusal) return connector
    const account = connector.accounts.find((it) => it.id === input.account)
    return account ? { connector, account } : new Refusal('UnknownAccount')
  }

  /** The Connector as it is now, for the person who manages it. */
  const current = async (id: string): Promise<ConnectorView | Refusal> => {
    const found = await store.get(id)
    if (!found.ok) return new Refusal('StorageUnavailable')
    return found.value === null ? new Refusal('UnknownConnector') : connectorView(found.value, true)
  }

  /** Forgets the credentials of `accounts`; `false` when one could not be removed. */
  const forget = async (connector: Connector, accounts: readonly ConnectorAccount[]) => {
    if (!secrets) return true
    for (const account of accounts) {
      const removed = await secrets.remove(credentialRef(connector, account))
      if (!removed.ok) return false
    }
    return true
  }

  /**
   * What the person does next for `account`: sign in, give a key where the service takes only one,
   * or nothing when it is ready.
   */
  const next = (
    connector: Connector,
    account: ConnectorAccount,
    { withKey = false, asked = false } = {},
  ) => {
    const view = connectorView(connector, true)
    if (account.status === 'ready' && !(asked && account.auth === 'none')) return view
    const entry = entryOf(connector)
    const signs = entry === undefined || entry.signIn.includes('oauth') || signsInRegistered(entry)
    const takesKey = entry === undefined || entry.signIn.includes('key')
    const pending: Pending = {
      connector: connector.id,
      account: account.id,
      ...(asked ? { asked } : {}),
    }
    return signs && !(withKey && takesKey)
      ? new Waiting(
          {
            for: 'sign-in',
            connector: connector.id,
            account: account.id,
            name: entry?.name ?? connector.name,
          },
          pending,
          view,
        )
      : new Waiting({ for: 'secret', fields: [KEY_FIELD] }, pending, view)
  }

  /**
   * Goes on with an account that waited for the person, once they signed in or gave its key. Wica
   * kept which account it is, so nothing the caller says now changes it.
   */
  const resume = async (call: ServiceCall, pending: Pending) => {
    const found = await store.get(pending.connector)
    if (!found.ok) return new Refusal('StorageUnavailable')
    const account = found.value?.accounts.find((it) => it.id === pending.account)
    if (!found.value || !account) return new Refusal('UnknownConnector', 'It was removed.')
    const key = call.secrets?.[KEY_FIELD.name]
    return key === undefined
      ? next(found.value, account, { asked: pending.asked === true })
      : keep(call.principal, found.value, account, key)
  }

  /** Keeps `key` as the credential of `account`, which is ready from then on. */
  const keep = async (
    principal: Principal,
    connector: Connector,
    account: ConnectorAccount,
    key: string,
  ) => {
    if (!secrets) return new Refusal('NotOffered')
    const entry = entryOf(connector)
    if (entry && !entry.signIn.includes('key'))
      return new Refusal('NotOffered', 'This service takes no key: sign in instead.')
    if (key === '' || key.length > KEY_MAX) return new Refusal('InvalidRequest')
    // The key will go through the Connector's machine, whose person must be able to use it.
    if (connector.machineId !== null) {
      const carried = carriedSecrets(connector, [account])
      const checked = await machineNamed(principal, connector.machineId, carried)
      if (checked instanceof Refusal) return checked
    }
    const written = await secrets.write(credentialRef(connector, account), { kind: 'key', key })
    if (!written.ok) return new Refusal('StorageUnavailable')
    const changed = await store.updateAccount(
      account.id,
      { auth: 'key', status: 'ready', client: null },
      now(),
    )
    return changed.ok ? current(connector.id) : storeRefusal(changed.failure)
  }

  // The clients registered with services, which only this Wica's administrators give (ADR 0024).
  const administers = ({ principal }: ServiceCall) =>
    deny(principal, 'instance.administer', { kind: 'instance' })
  /** The service whose registered client the input names, once the caller administers Wica. */
  const registeredEntry = async (input: Input) => {
    if (!secrets) return new Refusal('NotOffered', 'This server keeps no secrets.')
    const entry = typeof input.service === 'string' ? catalogEntry(input.service) : undefined
    return entry?.registered === undefined ? new Refusal('UnknownCatalogEntry') : { entry, secrets }
  }

  return [
    {
      name: 'list_connectors',
      kind: 'read',
      right: 'connector.use',
      description:
        'List the outside services (Connectors) the person may use, such as Notion or GitHub, with the accounts of each and whether each account is signed in.',
      input: NOTHING,
      async run({ principal, person }) {
        const viewer = await orgs.viewer(person)
        if (!viewer.ok) return new Refusal('StorageUnavailable')
        const visible = await store.visibleTo({
          personId: person,
          organizationIds: [...viewer.value.organizations.keys()],
        })
        if (!visible.ok) return new Refusal('StorageUnavailable')
        const shown = await usable(principal, CONNECTORS, visible.value, connectorResource)
        if (shown instanceof Refusal) return shown
        return { connectors: shown.map(({ item, manage }) => connectorView(item, manage)) }
      },
    },
    {
      name: 'list_known_services',
      kind: 'read',
      right: 'connector.use',
      description:
        'List the known services Wica can connect without an address, such as Notion, GitHub or Google Drive, and how the person signs in to each.',
      input: NOTHING,
      async run() {
        const registered = await registeredServices(secrets)
        if (!registered.ok) return new Refusal('StorageUnavailable')
        return { entries: CONNECTOR_CATALOG.map((entry) => catalogView(entry, registered.value)) }
      },
    },
    {
      name: 'connect_service',
      kind: 'change',
      right: 'connector.manage',
      description:
        'Connect an outside service for the person, such as Notion, from its id in list_known_services, or any MCP server from its address. Wica shows the person a button to sign in, or a field for a key, and gives you the result once they are done. Never ask for a password or a key yourself.',
      input: object({
        catalogId: text('The id of a known service, such as notion. Leave out with url.'),
        url: text('The address of another MCP server. Needs name.'),
        name: text(
          'A name of lowercase letters, digits and dashes; the id of the known service when left out.',
        ),
        label: LABEL,
        machine: text('The name of the machine to reach the server through, if any.'),
        key: {
          type: 'boolean',
          description: 'True to connect with a key the person has, rather than a sign-in.',
        },
        owner: OWNER_INPUT,
        visibility: VISIBILITY_INPUT,
      }),
      // An agent that uses some Connectors only would not reach the one it connects (ADR 0056).
      async joint({ principal }, input) {
        if (principal.kind !== 'agent' || principal.grants.connector === null) return null
        const agent = await options.agentName(principal.agentId)
        const given = readNew(input)
        if (agent === null || given === null || given === 'unknown') return null
        // A service Wica knows has its name from Wica; another one has only its address.
        const service =
          'entry' in given.server
            ? given.server.entry.name
            : `${quoted(given.name)} at ${hostOf(given.server.url)}`
        return {
          words: {
            both: `Connect ${service} and give it to ${quoted(agent)}`,
            alone: `Connect ${service} only`,
          },
          service: 'give_to_agent',
          input: (value) => ({
            agent: principal.agentId,
            kind: 'connector',
            resource: isRecord(value) ? value.id : undefined,
          }),
        }
      },
      async run(call, input) {
        if (isPending(call.state)) return resume(call, call.state)
        const { principal, person } = call
        const given = readNew(input)
        if (given === 'unknown') return new Refusal('UnknownCatalogEntry')
        if (given === null) return new Refusal('InvalidRequest')
        if ('entry' in given.server) {
          const registered = await registeredServices(secrets)
          if (!registered.ok) return new Refusal('StorageUnavailable')
          if (!connectable(given.server.entry, registered.value))
            return new Refusal('NotOffered', UNAVAILABLE)
        }
        if (reserved.has(given.name)) return new Refusal('NameTaken', RESERVED)
        const owner = ownerFromView(given.owner ?? { kind: 'person', id: person })
        const creating = await deny(principal, 'connector.manage', ownerResource(owner))
        if (creating) return creating
        let machineId: string | null = null
        // A new Connector's account holds no credential yet: its key or its sign-in checks the
        // machine again.
        if (given.machine !== undefined) {
          const found = await machineNamed(principal, given.machine, [])
          if (found instanceof Refusal) return found
          machineId = found
        }
        const url = address(
          'entry' in given.server ? given.server.entry.url : given.server.url,
          machineId !== null,
        )
        if (url === null)
          return new Refusal('InvalidRequest', 'This server does not connect this address.')
        const placement: Placement = { owner, visibility: given.visibility ?? ownVisibility(owner) }
        const id = options.newId()
        const placed = await placementRefusal(principal, 'connector', id, placement)
        if (placed) return placed
        const at = now()
        const catalogId = 'entry' in given.server ? given.server.entry.id : null
        const created = await store.create({
          id,
          name: given.name,
          url,
          catalogId,
          machineId,
          placement,
          accounts: [
            {
              id: options.newId(),
              connectorId: id,
              label: given.label,
              auth: 'none',
              // A known server needs a sign-in before its tools work.
              status: catalogId === null ? 'ready' : 'sign-in',
              client: null,
              createdBy: person,
              createdAt: at,
              updatedAt: at,
            },
          ],
          createdBy: person,
          createdAt: at,
          updatedAt: at,
        })
        if (!created.ok) return storeRefusal(created.failure)
        return next(created.value, created.value.accounts[0] as ConnectorAccount, {
          withKey: input.key === true,
        })
      },
    },
    {
      name: 'update_connector',
      kind: 'change',
      // A new address forgets the sign-in of every account.
      erases: (input) => input.url !== undefined,
      right: 'connector.manage',
      description:
        'Rename a Connector, change its address or the machine it goes through, or share it. A new address signs every account out.',
      input: object(
        {
          connector: CONNECTOR_ID,
          name: text('Its new name, of lowercase letters, digits and dashes.'),
          url: text('Its new address.'),
          machine: {
            type: ['string', 'null'],
            description: 'The machine to go through, or null to reach the server directly.',
          },
          visibility: VISIBILITY_INPUT,
        },
        ['connector'],
      ),
      async run(call, input) {
        const connector = await managed(call, input)
        if (connector instanceof Refusal) return connector
        const patch = readPatch(input)
        if (patch === null) return new Refusal('InvalidRequest')
        if (patch.name !== undefined && reserved.has(patch.name))
          return new Refusal('NameTaken', RESERVED)
        const wanted = patch.machine === undefined ? connector.machineId : patch.machine
        // The address it keeps or gets must suit the way Wica reaches it from now on.
        const url =
          patch.url === undefined && wanted === connector.machineId
            ? connector.url
            : address(patch.url ?? connector.url, wanted !== null)
        if (url === null)
          return new Refusal('InvalidRequest', 'This server does not connect this address.')
        // Every change checks the machine again, the one it keeps included (ADR 0054): the manager
        // must still be able to use it, and its person must manage the credentials it would carry,
        // which a new address drops.
        let machineId: string | null = null
        if (wanted !== null) {
          const carried =
            url === connector.url ? carriedSecrets(connector, credentialed(connector)) : []
          const found = await machineNamed(call.principal, wanted, carried)
          if (found instanceof Refusal) return found
          machineId = found
        }
        // A service from the catalog stays at its official server (ADR 0024).
        if (connector.catalogId !== null && url !== connector.url)
          return new Refusal('InvalidRequest', 'A known service keeps its own address.')
        if (patch.visibility) {
          const placed = await placementRefusal(call.principal, 'connector', connector.id, {
            owner: connector.placement.owner,
            visibility: patch.visibility,
          })
          if (placed) return placed
        }
        // A credential belongs to the server it was given for: a new address drops every one. A
        // failure part way leaves accounts whose credential is gone, which ask for a sign-in at use.
        const moved = url !== connector.url
        if (moved && !(await forget(connector, connector.accounts)))
          return new Refusal('StorageUnavailable')
        const at = now()
        const changed = await store.update(
          connector.id,
          {
            ...(patch.name === undefined ? {} : { name: patch.name }),
            ...(moved ? { url } : {}),
            ...(machineId === connector.machineId ? {} : { machineId }),
            ...(patch.visibility ? { visibility: patch.visibility } : {}),
          },
          at,
        )
        if (!changed.ok) return storeRefusal(changed.failure)
        if (moved)
          for (const account of connector.accounts) {
            const reset = await store.updateAccount(
              account.id,
              { auth: 'none', status: 'ready', client: null },
              at,
            )
            if (!reset.ok) return storeRefusal(reset.failure)
          }
        return current(connector.id)
      },
    },
    {
      name: 'remove_connector',
      kind: 'always',
      right: 'connector.manage',
      description: 'Remove a Connector with all its accounts, for everyone who uses it.',
      input: object({ connector: CONNECTOR_ID }, ['connector']),
      async run(call, input) {
        const connector = await managed(call, input)
        if (connector instanceof Refusal) return connector
        // The credentials go first: a failure between leaves a Connector to sign in again.
        if (!(await forget(connector, connector.accounts))) return new Refusal('StorageUnavailable')
        const removed = await store.remove(connector.id)
        return removed.ok ? null : new Refusal('StorageUnavailable')
      },
    },
    {
      name: 'add_connector_account',
      kind: 'change',
      right: 'connector.manage',
      description:
        'Add another account to a Connector, such as a second Notion workspace. Wica then has the person sign it in.',
      input: object({ connector: CONNECTOR_ID, label: LABEL }, ['connector', 'label']),
      async run(call, input) {
        if (isPending(call.state)) return resume(call, call.state)
        const connector = await managed(call, input)
        if (connector instanceof Refusal) return connector
        const label = readLabel(input)
        if (label === null) return new Refusal('InvalidRequest')
        const at = now()
        const added = await store.addAccount({
          id: options.newId(),
          connectorId: connector.id,
          label,
          auth: 'none',
          status: needsCredential(connector) ? 'sign-in' : 'ready',
          client: null,
          createdBy: call.person,
          createdAt: at,
          updatedAt: at,
        })
        if (!added.ok) return storeRefusal(added.failure)
        const found = await store.get(connector.id)
        if (!found.ok) return new Refusal('StorageUnavailable')
        if (found.value === null) return new Refusal('UnknownConnector')
        return next(found.value, added.value)
      },
    },
    {
      name: 'rename_connector_account',
      kind: 'change',
      right: 'connector.manage',
      description: "Change the label of a Connector's account.",
      input: object({ connector: CONNECTOR_ID, account: ACCOUNT_ID, label: LABEL }, [
        'connector',
        'account',
        'label',
      ]),
      async run(call, input) {
        const found = await managedAccount(call, input)
        if (found instanceof Refusal) return found
        const label = readLabel(input)
        if (label === null) return new Refusal('InvalidRequest')
        const changed = await store.updateAccount(found.account.id, { label }, now())
        return changed.ok ? current(found.connector.id) : storeRefusal(changed.failure)
      },
    },
    {
      name: 'remove_connector_account',
      kind: 'always',
      right: 'connector.manage',
      description: 'Remove one account of a Connector that has several, with its sign-in.',
      input: object({ connector: CONNECTOR_ID, account: ACCOUNT_ID }, ['connector', 'account']),
      async run(call, input) {
        const found = await managedAccount(call, input)
        if (found instanceof Refusal) return found
        const { connector, account } = found
        // Checked before the credential goes, so the last account keeps it.
        if (connector.accounts.length === 1) return new Refusal('LastAccount')
        if (!(await forget(connector, [account]))) return new Refusal('StorageUnavailable')
        const removed = await store.removeAccount(account.id)
        return removed.ok ? current(connector.id) : storeRefusal(removed.failure)
      },
    },
    {
      name: 'sign_in_connector_account',
      kind: 'change',
      right: 'connector.manage',
      description:
        'Have the person sign in an account of a Connector that is signed out, or whose server refuses calls without a sign-in. Wica shows them the button, and gives you the result once they are back.',
      input: object({ connector: CONNECTOR_ID, account: ACCOUNT_ID }, ['connector', 'account']),
      async run(call, input) {
        if (isPending(call.state)) return resume(call, call.state)
        const found = await managedAccount(call, input)
        return found instanceof Refusal
          ? found
          : next(found.connector, found.account, { asked: true })
      },
    },
    {
      // The button of a sign-in, which the person alone presses.
      name: 'start_connector_sign_in',
      kind: 'answer',
      right: 'connector.manage',
      description: "Start the person's sign-in with an account of a Connector.",
      input: object({ connector: CONNECTOR_ID, account: ACCOUNT_ID }, ['connector', 'account']),
      async run(call, input) {
        const found = await managedAccount(call, input)
        if (found instanceof Refusal) return found
        if (!signIn || call.address === undefined) return new Refusal('NotOffered')
        const entry = entryOf(found.connector)
        if (entry && !entry.signIn.includes('oauth') && !signsInRegistered(entry))
          return new Refusal('NotOffered', 'This service does not offer this sign-in to Wica.')
        const started = await signIn.start(
          found.connector,
          found.account,
          call.principal,
          new URL(apiPaths.connectorCallback(), call.address).href,
        )
        if (started.ok) return started.value
        switch (started.failure._tag) {
          case 'StorageUnavailable':
            return new Refusal('StorageUnavailable')
          case 'ClientMissing':
            return new Refusal('NotOffered', UNAVAILABLE)
          case 'MachineUnreachable':
            return new Refusal('MachineUnreachable', started.failure.message)
          case 'SecretWithheld':
            return new Refusal('SecretWithheld', started.failure.message)
          default:
            return new Refusal('SignInFailed', started.failure._tag)
        }
      },
    },
    {
      // Where the service sends the person's browser back.
      name: 'finish_connector_sign_in',
      kind: 'answer',
      right: 'connector.manage',
      description: "Finish the person's sign-in with the code the service sent back.",
      input: object({
        state: text('The state.'),
        code: text('The code.'),
        iss: text('The issuer.'),
      }),
      async run({ principal }, input) {
        if (!signIn || typeof input.state !== 'string' || typeof input.code !== 'string')
          return new Refusal(
            'InvalidRequest',
            // The service's code for what went wrong, and no sentence of its own.
            typeof input.error === 'string' && /^[a-z_]{1,64}$/u.test(input.error)
              ? input.error
              : undefined,
          )
        // The rights are read again: they may have changed while the person was away.
        const done = await signIn.finish(
          input.state,
          principal,
          input.code,
          typeof input.iss === 'string' ? input.iss : null,
          (it) => may(principal, 'connector.manage', connectorResource(it)),
        )
        if (!done.ok) return new Refusal('SignInFailed', done.failure._tag)
        return { connector: done.value.connectorId, account: done.value.id }
      },
    },
    {
      name: 'give_connector_key',
      kind: 'change',
      right: 'connector.manage',
      description:
        "Have the person give the key of a Connector's account, in a field only Wica reads.",
      input: object({ connector: CONNECTOR_ID, account: ACCOUNT_ID }, ['connector', 'account']),
      secrets: [KEY_FIELD],
      async run(call, input) {
        const found = await managedAccount(call, input)
        if (found instanceof Refusal) return found
        return keep(call.principal, found.connector, found.account, call.secrets?.value ?? '')
      },
    },
    {
      name: 'sign_out_connector_account',
      kind: 'always',
      right: 'connector.manage',
      description: 'Sign an account of a Connector out: Wica forgets its sign-in or its key.',
      input: object({ connector: CONNECTOR_ID, account: ACCOUNT_ID }, ['connector', 'account']),
      async run(call, input) {
        const found = await managedAccount(call, input)
        if (found instanceof Refusal) return found
        if (!(await forget(found.connector, [found.account])))
          return new Refusal('StorageUnavailable')
        const signedOut = needsCredential(found.connector)
          ? { status: 'sign-in' as const, client: null }
          : { status: 'ready' as const }
        const changed = await store.updateAccount(found.account.id, signedOut, now())
        return changed.ok ? current(found.connector.id) : storeRefusal(changed.failure)
      },
    },
    {
      name: 'list_registered_clients',
      kind: 'read',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: list the services that need a client registered with them, such as GitHub, and whether each has one.',
      input: NOTHING,
      async run(call) {
        const registered = await registeredServices(secrets)
        if (!registered.ok) return new Refusal('StorageUnavailable')
        const callback = apiPaths.connectorCallback()
        const redirectUrl =
          call.address === undefined ? callback : new URL(callback, call.address).href
        const clients: ConnectorClientView[] = REGISTERED_SERVICES.map((entry) => ({
          service: entry.id,
          name: entry.name,
          configured: registered.value.has(entry.id),
          redirectUrl,
          registration: entry.registered?.registration ?? entry.documentation,
        }))
        return { clients }
      },
    },
    {
      name: 'set_registered_client',
      kind: 'change',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: give the client registered with a service. The person gives its secret in a field only Wica reads.',
      input: object(
        {
          service: text('The id of the service, from list_registered_clients.'),
          clientId: text('The id of the client, which the service shows.'),
        },
        ['service', 'clientId'],
      ),
      secrets: [{ name: 'clientSecret', label: 'Client secret' }],
      async run(call, input) {
        const found = await registeredEntry(input)
        if (found instanceof Refusal) return found
        const { clientId } = input
        const clientSecret = call.secrets?.clientSecret
        if (!isValue(clientId) || !isValue(clientSecret)) return new Refusal('InvalidRequest')
        const written = await found.secrets.write(
          registeredClientRef(found.entry.id),
          clientMaterial({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
        )
        return written.ok ? null : new Refusal('StorageUnavailable')
      },
    },
    {
      name: 'remove_registered_client',
      kind: 'always',
      administers: true,
      right: administers,
      description:
        'For an administrator of this Wica: remove the client registered with a service.',
      input: object({ service: text('The id of the service.') }, ['service']),
      async run(call, input) {
        const found = await registeredEntry(input)
        if (found instanceof Refusal) return found
        const removed = await found.secrets.remove(registeredClientRef(found.entry.id))
        return removed.ok ? null : new Refusal('StorageUnavailable')
      },
    },
  ]
}
