// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values. An owner and a visibility are kept as one key each, so one
// unique index holds a name per owner and one comparison finds what an audience may see. An
// account row holds a label unique in its Connector.

import {
  ownerKey,
  ownerOfKey,
  type Placement,
  visibilityKey,
  visibilityOfKey,
} from '../../orgs/port.ts'
import type {
  AccountPatch,
  Connector,
  ConnectorAccount,
  ConnectorAuth,
  ConnectorPatch,
  ConnectorStatus,
} from '../port.ts'

export { audienceKeys, ownerKey } from '../../orgs/port.ts'

export type ConnectorRow = {
  id: string
  name: string
  url: string
  catalogId: string | null
  machineId: string | null
  ownerKey: string
  visibilityKey: string
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

export type AccountRow = {
  id: string
  connectorId: string
  label: string
  auth: ConnectorAuth
  status: ConnectorStatus
  clientTokenUrl: string | null
  clientId: string | null
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

export const toAccount = (row: AccountRow): ConnectorAccount => ({
  id: row.id,
  connectorId: row.connectorId,
  label: row.label,
  auth: row.auth,
  status: row.status,
  client:
    row.clientTokenUrl !== null && row.clientId !== null
      ? { tokenUrl: row.clientTokenUrl, clientId: row.clientId }
      : null,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
})

/** Oldest first, then by id, as the port orders a Connector's accounts. */
const byCreation = (a: AccountRow, b: AccountRow) =>
  a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The Connector of `row` with its accounts, found among `accounts` by their Connector's id. */
export const toConnector = (row: ConnectorRow, accounts: readonly AccountRow[]): Connector => ({
  id: row.id,
  name: row.name,
  url: row.url,
  catalogId: row.catalogId,
  machineId: row.machineId,
  placement: { owner: ownerOfKey(row.ownerKey), visibility: visibilityOfKey(row.visibilityKey) },
  accounts: accounts
    .filter((account) => account.connectorId === row.id)
    .toSorted(byCreation)
    .map(toAccount),
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
})

const placementColumns = (placement: Placement) => ({
  ownerKey: ownerKey(placement.owner),
  visibilityKey: visibilityKey(placement.visibility),
})

export const connectorRow = (connector: Connector): ConnectorRow => ({
  id: connector.id,
  name: connector.name,
  url: connector.url,
  catalogId: connector.catalogId,
  machineId: connector.machineId,
  ...placementColumns(connector.placement),
  createdBy: connector.createdBy,
  createdAt: connector.createdAt,
  updatedAt: connector.updatedAt,
})

export const accountRow = (account: ConnectorAccount): AccountRow => ({
  id: account.id,
  connectorId: account.connectorId,
  label: account.label,
  auth: account.auth,
  status: account.status,
  clientTokenUrl: account.client?.tokenUrl ?? null,
  clientId: account.client?.clientId ?? null,
  createdBy: account.createdBy,
  createdAt: account.createdAt,
  updatedAt: account.updatedAt,
})

/** The columns a Connector's patch changes. */
export function patchColumns(patch: ConnectorPatch, at: Date): Partial<ConnectorRow> {
  return {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.url === undefined ? {} : { url: patch.url }),
    ...(patch.machineId === undefined ? {} : { machineId: patch.machineId }),
    ...(patch.visibility === undefined ? {} : { visibilityKey: visibilityKey(patch.visibility) }),
    updatedAt: at,
  }
}

/** The columns an account's patch changes. */
export function accountPatchColumns(patch: AccountPatch, at: Date): Partial<AccountRow> {
  return {
    ...(patch.label === undefined ? {} : { label: patch.label }),
    ...(patch.auth === undefined ? {} : { auth: patch.auth }),
    ...(patch.status === undefined ? {} : { status: patch.status }),
    ...(patch.client === undefined
      ? {}
      : {
          clientTokenUrl: patch.client?.tokenUrl ?? null,
          clientId: patch.client?.clientId ?? null,
        }),
    updatedAt: at,
  }
}
