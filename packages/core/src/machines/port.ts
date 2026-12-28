import type {
  ForwardFailure,
  ForwardRefusal,
  ForwardRequest,
  ForwardResponse,
  LocalServerConfig,
  MachineDescription,
} from '../protocol/index.ts'
import { placed } from '../authz/port.ts'
import type { Visibility } from '../orgs/port.ts'
import type { Result } from '../result.ts'

export type {
  ForwardFailure,
  ForwardRefusal,
  ForwardRequest,
  ForwardResponse,
  LocalServerConfig,
  MachineDescription,
}

/** A machine paired with Wica. Wica keeps only its public key. */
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
  /** The start of the machine Wica saw last; its processes belong to it. */
  readonly bootId: string | null
  /**
   * Who else's agents may use it besides its person's (ADR 0004): nobody, the members of one of
   * the person's organizations, or everyone on the instance.
   */
  readonly visibility: Visibility
}

/**
 * A machine as the authorization sees it (ADR 0004): its person's, shared as its visibility says.
 * An endpoint, which has no visibility, is its person's alone.
 */
export function machineResource(
  machine: Pick<Machine, 'id' | 'owner'> & { readonly visibility?: Visibility },
): ReturnType<typeof placed> {
  return placed('machine', machine.id, {
    owner: { kind: 'person', personId: machine.owner },
    visibility: machine.visibility ?? { level: 'private' },
  })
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
  /** `null` once the conversation was put away: nothing waits for it, and it is to stop. */
  readonly conversationId: string | null
  /**
   * The people other than the agent's owner who asked for it (ADR 0082); `null` for one that does
   * not say it, from before Wica kept it.
   */
  readonly askedBy: readonly string[] | null
  readonly bootId: string
  readonly createdAt: Date
}

/**
 * A background call on a machine, kept until its outcome reaches its conversation, so that it
 * survives a restart of Wica. It waits for its machine until `deadline`; once `sentAt` is set,
 * the machine received it and may have acted.
 */
export type BackgroundCall = {
  readonly conversationId: string
  /** The harness's call identifier, unique within the conversation. */
  readonly callId: string
  /** The people other than the agent's owner who asked for it, as for `MachineTask`. */
  readonly askedBy: readonly string[] | null
  /** The person whose machines the call reaches. */
  readonly owner: string
  /** The Machines MCP tool, such as `run_command`. */
  readonly tool: string
  /** The tool's input, with the machine it names. */
  readonly input: Record<string, unknown>
  readonly deadline: Date
  readonly createdAt: Date
  readonly sentAt: Date | null
  /**
   * The process that runs the call, until `heldUntil`: while it holds it, no other process of the
   * same server takes the call up.
   */
  readonly holder: string | null
  readonly heldUntil: Date | null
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

  /**
   * Ends the pending pairing `id` at `now`, as if it expired then, so that its code can no longer
   * be approved. A pairing already approved or expired stays as it is.
   */
  closePairing(id: string, now: Date): Promise<Result<void, StorageUnavailable>>

  machine(id: string): Promise<Result<Machine | null, StorageUnavailable>>
  /** The machines of `owner`, by name. */
  machines(owner: string): Promise<Result<Machine[], StorageUnavailable>>
  /**
   * The machines `personId` may reach by their placement: theirs, and those shared with one of
   * `organizationIds` or with the instance, by name. Whether they may use one is the
   * authorization's decision.
   */
  machinesFor(
    personId: string,
    organizationIds: readonly string[],
  ): Promise<Result<Machine[], StorageUnavailable>>
  /** Removes the machine of `owner`, with its tasks and the pairing that created it. */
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
  /** The tasks of the current start of every machine. */
  startedTasks(): Promise<Result<MachineTask[], StorageUnavailable>>
  /**
   * Parts the tasks of these conversations from them, as they are put away: each task is then kept
   * until its machine stopped it, whatever becomes of the conversation (ADR 0082).
   */
  leaveTasks(conversationIds: readonly string[]): Promise<Result<void, StorageUnavailable>>
  /** Forgets a task its machine stopped; forgetting one not kept succeeds. */
  removeTask(machineId: string, taskId: string): Promise<Result<void, StorageUnavailable>>

  /** Records an MCP server a person registered at an address, which Wica reaches as a machine. */
  putEndpoint(endpoint: MachineEndpoint): Promise<Result<void, StorageUnavailable>>
  endpoint(id: string): Promise<Result<MachineEndpoint | null, StorageUnavailable>>
  /** The endpoints of `owner`, by name. */
  endpoints(owner: string): Promise<Result<MachineEndpoint[], StorageUnavailable>>
  removeEndpoint(owner: string, id: string): Promise<Result<void, StorageUnavailable | NotFound>>

  /**
   * Keeps a background call until its outcome is delivered. `created` is false when a call with
   * the same conversation and identifier is already kept, which is left unchanged.
   */
  recordBackgroundCall(
    call: BackgroundCall,
  ): Promise<Result<{ created: boolean }, StorageUnavailable>>
  /**
   * Records that the call is being sent to its machine, once: `false` when it was already marked,
   * and then the caller does not send it.
   */
  markBackgroundCallSent(
    conversationId: string,
    callId: string,
    at: Date,
  ): Promise<Result<boolean, StorageUnavailable | NotFound>>
  /**
   * Gives the call to `holder` until `until`, when no other holder holds it at `now`; a holder
   * renews its own hold the same way. `false` when another holds it or it is not kept.
   */
  claimBackgroundCall(
    conversationId: string,
    callId: string,
    holder: string,
    until: Date,
    now: Date,
  ): Promise<Result<boolean, StorageUnavailable>>
  /** Forgets a call whose outcome was delivered; forgetting a call not kept succeeds. */
  removeBackgroundCall(
    conversationId: string,
    callId: string,
  ): Promise<Result<void, StorageUnavailable>>
  /** Every background call kept, by deadline. */
  backgroundCalls(): Promise<Result<BackgroundCall[], StorageUnavailable>>
}

/**
 * An MCP server a person registered at an address, reached over HTTP or through a tunnel such as
 * Cloudflare Tunnel or Tailscale (ADR 0006). Wica opens the connection, so nothing pairs.
 */
export type MachineEndpoint = {
  readonly id: string
  readonly owner: string
  readonly name: string
  /** The address of the server's Streamable HTTP transport. */
  readonly url: string
  readonly createdAt: Date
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
  /** Wica could not reach the connections of its machines; nothing ran. */
  | { readonly _tag: 'LinkUnavailable'; readonly cause: unknown }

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
  /** The people other than the agent's owner who asked for it, whom that process is for too. */
  readonly askedBy: readonly string[]
  readonly signal?: AbortSignal
  /**
   * Runs once the machine is connected, just before the call goes to it. `refused`: the call fails
   * with `UnknownMachine`; `unrecorded`: it fails with `StorageUnavailable`. Either way the call
   * never reaches the machine.
   */
  readonly beforeSend?: () => Promise<SendDecision>
}

/** Whether a call goes to its machine, decided just before it would. */
export type SendDecision = 'send' | 'refused' | 'unrecorded'

/** A paired machine or a registered endpoint, as an agent names it. */
export type MachineTarget = {
  readonly id: string
  readonly name: string
  readonly kind: 'machine' | 'endpoint'
  /** The person who paired the machine or registered the endpoint. */
  readonly owner: string
  /** Who else may use a paired machine; an endpoint is its person's alone. */
  readonly visibility: Visibility
}

export type MachineCalls = {
  /**
   * The machine or endpoint named by `machine` that `owner` reaches, by identifier first, then by
   * name: their own paired machine, then one shared with them, then their endpoint.
   */
  /**
   * The target `owner` names by `machine`: an identifier first, then a name of their own machines
   * and endpoints, then a name shared with them by exactly one other person's machine, so nobody
   * can take a person's calls by sharing a machine under one of their names.
   */
  find(owner: string, machine: string): Promise<Result<MachineTarget, CallFailure>>
  /** The paired machines `owner` reaches: theirs, then those shared with them, by name. */
  reachable(owner: string): Promise<Result<Machine[], CallFailure>>
  call(call: MachineCall): Promise<Result<ToolResult, CallFailure>>
}

/** The links could not be reached, such as the database or the object that carries them. */
export type LinkUnavailable = { readonly _tag: 'LinkUnavailable'; readonly cause: unknown }

export type LinkFailure =
  /** An awaited call found the machine offline; nothing ran. */
  | { readonly _tag: 'MachineOffline' }
  /** A call waited for the machine until its deadline, or until its signal aborted; nothing ran. */
  | { readonly _tag: 'DeadlineExceeded' }
  /** The connection dropped, or the call was aborted, while it ran: the machine may have acted. */
  | { readonly _tag: 'ConnectionLost'; readonly cause: unknown }
  | LinkUnavailable

/**
 * Why a forwarded HTTP request (ADR 0047) did not get its response: as a call, or because the
 * machine refused or could not send it, or because the target is an endpoint, which forwards
 * nothing.
 */
export type ForwardLinkFailure =
  | LinkFailure
  | ForwardRefusal
  | { readonly _tag: 'ForwardingUnavailable' }

export type LinkCall = {
  readonly tool: string
  readonly input: Record<string, unknown>
  /** `null` for an awaited call; otherwise until when the call waits for the machine to connect. */
  readonly wait: Date | null
  readonly signal?: AbortSignal
}

/**
 * Wica's way to the machines connected to it, wherever their connection lives: in this
 * process, in a machine's Durable Object, in another process of a Compose deployment, or at the
 * address of an endpoint (ADR 0012). Every operation names the machine by its identifier.
 */
export interface MachineLinks {
  /** Whether a call made now would reach the machine. */
  online(machineId: string): Promise<Result<boolean, LinkUnavailable>>
  call(machineId: string, call: LinkCall): Promise<Result<ToolResult, LinkFailure>>
  /**
   * Has the machine send `request` and stream its response back (ADR 0047). Like an awaited
   * call, it fails at once with `MachineOffline` when the machine is not connected. Once the
   * response arrives, a link that drops errors its body with a `ForwardBodyError`; aborting
   * `signal` or cancelling the body stops the request on the machine.
   */
  forward(
    machineId: string,
    request: ForwardRequest,
    signal?: AbortSignal,
  ): Promise<Result<ForwardResponse, ForwardLinkFailure>>
  /**
   * Sends the Local servers Wica now holds for the machine's owner, when it is connected. A
   * link that carries no Local servers, such as an endpoint's, takes them and does nothing.
   */
  pushLocalServers(
    machineId: string,
    servers: readonly LocalServerConfig[],
  ): Promise<Result<void, LinkUnavailable>>
  /** Closes the machine's connection, when it has one; the machine may connect again. */
  disconnect(machineId: string): Promise<Result<void, LinkUnavailable>>
}

/** A machine's live connection, held where its socket arrived. */
export interface MachineConnection {
  readonly machineId: string
  readonly owner: string
  /** Rejects when the connection drops before the machine answers. */
  call(tool: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult>
  /** Has the machine send `request`, as `MachineLinks.forward` describes. */
  forward(
    request: ForwardRequest,
    signal?: AbortSignal,
  ): Promise<Result<ForwardResponse, ForwardFailure>>
  pushLocalServers(servers: readonly LocalServerConfig[]): void
  close(): void
}

/** Where a machine's session hands its connection, once the machine proved itself. */
export interface LinkHost {
  /**
   * Holds `connection` as its machine's connection. A connection already there is closed: the
   * machine opened a new one, so the old one is dead even if its socket has not said so yet.
   */
  attach(connection: MachineConnection): void
  /** Forgets `connection` when it is still its machine's connection. */
  detach(connection: MachineConnection): void
}

/**
 * Wica did not send the request, because it carries a secret that the person who controls the
 * machine may not manage (ADR 0054). `machine` is the machine's name.
 */
export type SecretWithheld = { readonly _tag: 'SecretWithheld'; readonly machine: string }

/** Why a request through a machine got no response, as `MachineFetchError` carries it. */
export type MachineFetchFailure = CallFailure | ForwardLinkFailure | SecretWithheld

/**
 * How a forwarded request fails, as fetch fails: a `TypeError`, which code written for fetch
 * takes for a network error, with the failure's tag for code that tells them apart.
 */
export class MachineFetchError extends TypeError {
  override name = 'MachineFetchError'
  readonly failure: MachineFetchFailure
  constructor(failure: MachineFetchFailure, machine: string) {
    super(describe(failure, machine))
    this.failure = failure
  }
}

function describe(failure: MachineFetchFailure, machine: string): string {
  switch (failure._tag) {
    case 'Refused':
    case 'Failed':
      return `The machine ${machine} did not forward the request: ${failure.message}`
    case 'ForwardingUnavailable':
      return `${machine} is an endpoint, which forwards no request.`
    case 'UnknownMachine':
      return `No machine is named ${machine}.`
    case 'MachineOffline':
      return `The machine ${machine} is offline.`
    case 'ConnectionLost':
      return `The connection to ${machine} dropped during the request.`
    case 'SecretWithheld':
      return secretWithheldReason(machine)
    default:
      return `The request through ${machine} failed: ${failure._tag}.`
  }
}

/** Why Wica sends no key or sign-in through `machine` (ADR 0054), in words for the person. */
export const secretWithheldReason = (machine: string): string =>
  `Wica does not send this key or sign-in through the machine ${machine}, because the person whose machine it is does not manage it.`

// ---------------------------------------------------------------------------------------------
// What is reached through a machine

/**
 * The machine of what was reached through one that was removed. No machine has this name, so what
 * was reached through it is not reached at all, and never directly instead.
 */
export const REMOVED_MACHINE = 'removed'

/** The machine something is reached through, as the columns of a table keep it. */
export type MachineColumns = { readonly throughMachine: boolean; readonly machineId: string | null }

export const machineColumns = (machineId: string | null): MachineColumns => ({
  throughMachine: machineId !== null,
  machineId: machineId === REMOVED_MACHINE ? null : machineId,
})

export const machineOfColumns = ({ throughMachine, machineId }: MachineColumns): string | null =>
  throughMachine ? (machineId ?? REMOVED_MACHINE) : null
