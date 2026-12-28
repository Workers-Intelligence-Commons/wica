// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values.

import type {
  BackgroundCall,
  LocalServerConfig,
  Machine,
  MachineDescription,
  MachineTask,
  Pairing,
} from '../port.ts'
import { type Access, visibilityOf } from '../../access-rows.ts'

const description = (text: string | null): MachineDescription | null =>
  text === null ? null : (JSON.parse(text) as MachineDescription)

export const descriptionText = (value: MachineDescription | null): string | null =>
  value === null ? null : JSON.stringify(value)

type PairingRow = Omit<Pairing, 'description'> & { description: string | null }
export const toPairing = (row: PairingRow): Pairing => ({
  ...row,
  description: description(row.description),
})

export type MachineRow = Omit<Machine, 'description' | 'visibility'> & {
  description: string | null
}
export const toMachine = (row: MachineRow, accesses: readonly Access[] = []): Machine => ({
  ...row,
  description: description(row.description),
  visibility: visibilityOf(accesses),
})

export const toLocalServer = (row: {
  name: string
  command: string
  args: string
}): LocalServerConfig => ({
  name: row.name,
  command: row.command,
  args: JSON.parse(row.args) as string[],
})

export const toTask = (row: MachineTask): MachineTask => ({ ...row })

type BackgroundCallRow = Omit<BackgroundCall, 'input'> & { input: string }
export const toBackgroundCall = (row: BackgroundCallRow): BackgroundCall => ({
  ...row,
  input: JSON.parse(row.input) as Record<string, unknown>,
})
export const backgroundCallRow = (call: BackgroundCall): BackgroundCallRow => ({
  ...call,
  input: JSON.stringify(call.input),
})
