// Conversions between rows and the port's records, which both dialects share.

import type { CallPatch, CallRecord, CallStatus, Wait } from '../port.ts'
import { callerNamed, callerText, type ProgramName } from '../callers.ts'

/** The columns that name who calls, beside the person the call is made for. */
export type CallerColumns = {
  agentId: string | null
  checkId: string | null
  apiKeyId: string | null
  oauthClientId: string | null
}

const NOBODY: CallerColumns = { agentId: null, checkId: null, apiKeyId: null, oauthClientId: null }

/**
 * The columns that find the calls of who `text` names. Those of a program are found with its person,
 * since several people may connect the same one.
 */
export function callerColumns(text: string): CallerColumns & { person?: string } {
  const caller = callerNamed(text)
  if (caller === null) throw new Error(`no caller is named ${text}`)
  if (caller.kind === 'program') {
    const { person, program } = caller
    return {
      ...NOBODY,
      ...(program.kind === 'key' ? { apiKeyId: program.id } : {}),
      ...(program.kind === 'client' ? { oauthClientId: program.id } : {}),
      person,
    }
  }
  const { agentId } = caller
  return { ...NOBODY, agentId, checkId: caller.kind === 'check' ? caller.checkId : null }
}

const callerOf = ({ agentId, checkId, apiKeyId, oauthClientId, person }: CallRow): string => {
  if (agentId !== null)
    return callerText(
      checkId === null ? { kind: 'agent', agentId } : { kind: 'check', agentId, checkId },
    )
  const program: ProgramName =
    apiKeyId !== null
      ? { kind: 'key', id: apiKeyId }
      : oauthClientId !== null
        ? { kind: 'client', id: oauthClientId }
        : { kind: 'unknown' }
  return callerText({ kind: 'program', person, program })
}

export type CallRow = CallerColumns & {
  callId: string
  person: string
  rights: string | null
  askedBy: string | null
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
  caller: callerOf(row),
  callId: row.callId,
  person: row.person,
  service: row.service,
  joint: row.joint,
  reason: row.reason,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  rights: read(row.rights) as readonly string[] | null,
  askedBy: read(row.askedBy) as readonly string[] | null,
  input: JSON.parse(row.input) as unknown,
  status: row.status as CallStatus,
  wait: read(row.wait) as Wait | null,
  state: read(row.state),
  result: read(row.result),
})

export const callRow = ({ caller, ...call }: CallRecord): CallRow => ({
  ...callerColumns(caller),
  ...call,
  rights: written(call.rights),
  askedBy: written(call.askedBy),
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
