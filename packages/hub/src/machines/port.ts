import type {
  LocalServerConfig,
  MachineDescription,
} from '@workers-intelligence-commons/wica-machine/protocol'
import type { Resource } from '../authz/port.ts'
import type { Result } from '../result.ts'

export type { LocalServerConfig, MachineDescription }

/** A machine paired with the hub. The hub keeps only its public key. */
export type Machine = {
  readonly id: string
  /** The person who approved the pairing. */
  readonly owner: string
  readonly name: string
  /** The suite of the machine's current key. */
  readonly suite: string
  /** The machine's current public key, base64url. */
  readonly publicKey: string
  readonly description: MachineDescription | null
  readonly createdAt: Date
  readonly lastSeenAt: Date | null
  /** The start of the machine the hub saw last; its processes belong to it. */
  readonly bootId: string | null
}

/** A machine as the authorization sees it (ADR 0004): its person's, visible to them alone. */
export function machineResource(machine: Pick<Machine, 'id' | 'owner'>): Resource {
  return {
    kind: 'machine',
    id: machine.id,
    placement: {
      owner: { kind: 'person', personId: machine.owner },
      visibility: { level: 'private' },
    },
  }
}

/** A request to pair, waiting for a person to approve its code. */
export type Pairing = {
  readonly id: string
  /** The code the person approves, such as `K7QF-3MZD`. */
  readonly code: string
  /** SHA-256 of the secret the machine polls with, base64url. */
  readonly secretHash: string
  readonly name: string
  readonly suite: string
  readonly publicKey: string
  readonly description: MachineDescription | null
  /** The local address on the machine the browser goes to once approved, if any. */
  readonly callback: string | null
  readonly createdAt: Date
  readonly expiresAt: Date
  /** Set once approved. */
  readonly machineId: string | null
}

/** A process a machine runs for a conversation, as an MCP task. */
export type MachineTask = {
  readonly machineId: string
  readonly taskId: string
  readonly conversationId: string
  readonly bootId: string
  readonly createdAt: Date
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
export type NotFound = { readonly _tag: 'NotFound' }
/** The pairing expired or was already approved. */
export type PairingClosed = { readonly _tag: 'PairingClosed' }
/** The key changed since the caller read it, so the rotation did not happen. */
export type KeyChanged = { readonly _tag: 'KeyChanged' }
/** Another pending pairing holds this code. */
export type CodeTaken = { readonly _tag: 'CodeTaken' }

/**
 * Storage of machines, their pairings, their Local servers and their tasks. On every failure,
 * nothing has changed.
 */
export interface MachineStore {
  createPairing(pairing: Pairing): Promise<Result<void, StorageUnavailable | CodeTaken>>
  pairing(id: string): Promise<Result<Pairing | null, StorageUnavailable>>
  pairingByCode(code: string): Promise<Result<Pairing | null, StorageUnavailable>>
  /**
   * Approves the pending pairing under `code` for `owner`, and creates its machine under
   * `machineId` with the pairing's key. A pairing is approved once, before it expires.
   */
  approvePairing(input: {
    readonly code: string
    readonly owner: string
    readonly machineId: string
    readonly now: Date
  }): Promise<
    Result<{ machine: Machine; pairing: Pairing }, StorageUnavailable | NotFound | PairingClosed>
  >

  machine(id: string): Promise<Result<Machine | null, StorageUnavailable>>
  /** The machines of `owner`, by name. */
  machines(owner: string): Promise<Result<Machine[], StorageUnavailable>>
  /** Removes the machine of `owner`, with its tasks. */
  removeMachine(owner: string, id: string): Promise<Result<void, StorageUnavailable | NotFound>>
  /** Moves the machine to a new key, only while its key is still `from`. */
  rotateKey(input: {
    readonly id: string
    readonly from: string
    readonly suite: string
    readonly publicKey: string
  }): Promise<Result<Machine, StorageUnavailable | NotFound | KeyChanged>>
  /**
   * Records a connection of the machine. When `bootId` differs from the start recorded before, the
   * machine restarted: the tasks of earlier starts are forgotten and returned.
   */
  recordConnection(input: {
    readonly id: string
    readonly bootId: string
    readonly description: MachineDescription
    readonly now: Date
  }): Promise<Result<{ gone: MachineTask[] }, StorageUnavailable | NotFound>>

  /** Creates or replaces the Local server of `owner` with the same name. */
  putLocalServer(
    owner: string,
    server: LocalServerConfig,
  ): Promise<Result<void, StorageUnavailable>>
  localServers(owner: string): Promise<Result<LocalServerConfig[], StorageUnavailable>>
  removeLocalServer(
    owner: string,
    name: string,
  ): Promise<Result<void, StorageUnavailable | NotFound>>

  recordTask(task: MachineTask): Promise<Result<void, StorageUnavailable>>
  /** The tasks of the machine's current start. */
  tasks(machineId: string): Promise<Result<MachineTask[], StorageUnavailable>>
}

/** The result of a tool call on a machine, as MCP gives it. */
export type ToolResult = {
  readonly content: unknown[]
  readonly isError?: boolean
  readonly _meta?: Record<string, unknown>
}

export type CallFailure =
  /** The person has no machine with that identifier or name. */
  | { readonly _tag: 'UnknownMachine'; readonly machine: string }
  /** An awaited call found the machine offline; nothing ran. */
  | { readonly _tag: 'MachineOffline'; readonly machine: string }
  /** A background call's deadline passed before the machine came back; nothing ran. */
  | { readonly _tag: 'DeadlineExceeded'; readonly machine: string }
  /** The connection dropped during the call: the machine may or may not have acted. */
  | { readonly _tag: 'ConnectionLost'; readonly machine: string; readonly cause: unknown }
  | { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

export type CallMode =
  | { readonly kind: 'awaited' }
  | { readonly kind: 'background'; readonly deadline: Date }

export type MachineCall = {
  readonly owner: string
  /** The machine's identifier or name. */
  readonly machine: string
  readonly tool: string
  readonly input: Record<string, unknown>
  readonly mode: CallMode
  /** The conversation the call is made for; a process it starts belongs to it. */
  readonly conversationId: string
  readonly signal?: AbortSignal
}

export type MachineCalls = {
  /** The person's machine named by `machine`, by identifier first, then by name. */
  find(owner: string, machine: string): Promise<Result<Machine, CallFailure>>
  call(call: MachineCall): Promise<Result<ToolResult, CallFailure>>
}
