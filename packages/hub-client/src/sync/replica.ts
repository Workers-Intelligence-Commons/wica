import type { Change, Entry, HubMessage, Json } from './protocol.ts'

/** A change as the replica applied it, with whether its key held an entry before. */
export type AppliedChange = Change & { readonly existed: boolean }

/** What a message did to the replica. */
export type ReplicaOutcome =
  /** Nothing visible changed. */
  | { readonly kind: 'none' }
  /** The entries were replaced as a whole. */
  | { readonly kind: 'reset' }
  /**
   * These changes applied, in order. `gap` says that a later change could not apply because some
   * before it are missing: the client reads again from `position`.
   */
  | { readonly kind: 'changes'; readonly changes: readonly AppliedChange[]; readonly gap: boolean }

/** What a replica keeps between two runs of the client: its entries and the position they reflect. */
export type ReplicaSnapshot = { readonly position: number; readonly entries: readonly Entry[] }

type Reload = {
  readonly attempt: number
  readonly head: number
  readonly parts: (readonly Entry[] | undefined)[]
}

/**
 * The client's copy of one stream. It applies each change once, in order, and ignores a change it
 * already holds; the live text of each channel is kept apart from the entries.
 */
export class Replica {
  /** The position the entries reflect; `null` before the first reload. */
  position: number | null = null
  readonly entries = new Map<string, Json>()
  readonly live = new Map<string, string>()
  #reload: Reload | null = null
  #reloadedAttempt: number | null = null

  /** Takes the entries and the position the client kept from an earlier run. */
  restore(snapshot: ReplicaSnapshot) {
    this.clear()
    this.position = snapshot.position
    for (const { key, value } of snapshot.entries) this.entries.set(key, value)
  }

  snapshot(): ReplicaSnapshot | null {
    if (this.position === null) return null
    return {
      position: this.position,
      entries: [...this.entries].map(([key, value]) => ({ key, value })),
    }
  }

  /** Applies a part of a reload: the entries are replaced once every part of it has arrived. */
  reload(message: Extract<HubMessage, { t: 'reload' }>): ReplicaOutcome {
    // The first reload of an opening may go back, when the hub's log is behind the client. A later
    // one of the same opening never does: one behind the replica is a stale copy.
    if (
      this.#reloadedAttempt === message.attempt &&
      this.position !== null &&
      message.head < this.position
    )
      return { kind: 'none' }
    if (
      this.#reload === null ||
      this.#reload.attempt !== message.attempt ||
      this.#reload.head !== message.head ||
      this.#reload.parts.length !== message.parts
    )
      this.#reload = {
        attempt: message.attempt,
        head: message.head,
        parts: Array.from({ length: message.parts }, () => undefined),
      }
    this.#reload.parts[message.part] = message.entries
    if (this.#reload.parts.some((part) => part === undefined)) return { kind: 'none' }
    this.entries.clear()
    for (const part of this.#reload.parts)
      for (const { key, value } of part ?? []) this.entries.set(key, value)
    this.position = message.head
    this.#reloadedAttempt = message.attempt
    this.#reload = null
    return { kind: 'reset' }
  }

  /** Applies the changes that follow the replica's position, and stops at the first gap. */
  apply(changes: readonly Change[]): ReplicaOutcome {
    if (this.position === null) return { kind: 'none' }
    const applied: AppliedChange[] = []
    for (const change of changes) {
      if (change.position <= this.position) continue
      if (change.position > this.position + 1)
        return { kind: 'changes', changes: applied, gap: true }
      const existed = this.entries.has(change.key)
      if (change.op === 'put') this.entries.set(change.key, change.value)
      else this.entries.delete(change.key)
      this.position = change.position
      applied.push({ ...change, existed })
    }
    return applied.length > 0 ? { kind: 'changes', changes: applied, gap: false } : { kind: 'none' }
  }

  /**
   * Adds live text at `offset` of `channel`. A piece that leaves a hole is dropped, since the
   * settled entry will carry the whole text; a piece that overlaps adds only what is new.
   */
  addLive(channel: string, offset: number, text: string): boolean {
    const current = this.live.get(channel) ?? ''
    if (offset > current.length) return false
    const added = text.slice(current.length - offset)
    if (added.length === 0) return false
    this.live.set(channel, current + added)
    return true
  }

  /** Forgets the live channels the hub no longer streams. */
  keepLive(channels: readonly string[]): boolean {
    let changed = false
    for (const channel of this.live.keys())
      if (!channels.includes(channel)) changed = this.live.delete(channel) || changed
    return changed
  }

  /** Forgets everything, as when the person loses the right to read the stream. */
  clear() {
    this.position = null
    this.entries.clear()
    this.live.clear()
    this.#reload = null
  }
}
