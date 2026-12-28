// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values. A visibility is kept as one key, so that one comparison finds
// what an audience may see. An account row holds a label unique in its Connector.

import { type Access, visibilityOf } from '../../access-rows.ts'
import { ownerColumns, ownerOfColumns } from '../../orgs/port.ts'
import type {
  AccountPatch,
  Connector,
  ConnectorAccount,
  ConnectorAuth,
  ConnectorPatch,
  ConnectorStatus,
} from '../port.ts'

import { machineColumns, machineOfColumns } from '../../machines/port.ts'

export { ownerColumns } from '../../orgs/port.ts'

export type ConnectorRow = {
  id: string
  name: string
  url: string
  catalogId: string | null
  throughMachine: boolean
  machineId: string | null
  ownerPersonId: string | null
  ownerOrganizationId: string | null
  createdBy: string | null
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
  createdBy: string | null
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
export const toConnector = (
  row: ConnectorRow,
  accounts: readonly AccountRow[],
  accesses: readonly Access[] = [],
): Connector => ({
  id: row.id,
  name: row.name,
  url: row.url,
  catalogId: row.catalogId,
  machineId: machineOfColumns(row),
  placement: { owner: ownerOfColumns(row), visibility: visibilityOf(accesses) },
  accounts: accounts
    .filter((account) => account.connectorId === row.id)
    .toSorted(byCreation)
    .map(toAccount),
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
})

export const connectorRow = (connector: Connector): ConnectorRow => ({
  id: connector.id,
  name: connector.name,
  url: connector.url,
  catalogId: connector.catalogId,
  ...machineColumns(connector.machineId),
  ...ownerColumns(connector.placement.owner),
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
    ...(patch.machineId === undefined ? {} : machineColumns(patch.machineId)),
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
