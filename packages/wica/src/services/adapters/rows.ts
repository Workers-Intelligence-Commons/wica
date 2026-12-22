// Conversions between rows and the port's records, which both dialects share.

import type { CallPatch, CallRecord, CallStatus, Wait } from '../port.ts'

export type CallRow = {
  caller: string
  callId: string
  person: string
  rights: string | null
  service: string
  input: string
  status: string
  wait: string | null
  state: string | null
  joint: boolean
  reason: string | null
  result: string | null
  createdAt: Date
  updatedAt: Date
}

const written = (value: unknown): string | null =>
  value === null || value === undefined ? null : JSON.stringify(value)
const read = (column: string | null): unknown => (column === null ? null : JSON.parse(column))

export const toCall = (row: CallRow): CallRecord => ({
  ...row,
  rights: read(row.rights) as readonly string[] | null,
  input: JSON.parse(row.input) as unknown,
  status: row.status as CallStatus,
  wait: read(row.wait) as Wait | null,
  state: read(row.state),
  result: read(row.result),
})

export const callRow = (call: CallRecord): CallRow => ({
  ...call,
  rights: written(call.rights),
  input: JSON.stringify(call.input ?? null),
  wait: written(call.wait),
  state: written(call.state),
  result: written(call.result),
})

/** The columns a patch changes. */
export const patchColumns = (patch: CallPatch, at: Date): Partial<CallRow> => ({
  ...(patch.status === undefined ? {} : { status: patch.status }),
  ...('wait' in patch ? { wait: written(patch.wait) } : {}),
  ...('state' in patch ? { state: written(patch.state) } : {}),
  ...(patch.joint === undefined ? {} : { joint: patch.joint }),
  ...(patch.reason === undefined ? {} : { reason: patch.reason }),
  ...('result' in patch ? { result: written(patch.result) } : {}),
  updatedAt: at,
})

/** D1 binds at most 100 values in one query. */
const BOUND_AT_ONCE = 90

/** The identifiers, in parts that fit one query on every storage. */
export const inParts = (ids: readonly string[]): string[][] =>
  Array.from({ length: Math.ceil(ids.length / BOUND_AT_ONCE) }, (_, i) =>
    ids.slice(i * BOUND_AT_ONCE, (i + 1) * BOUND_AT_ONCE),
  )
