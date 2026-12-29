// The search in what was said (ADR 0099). Before it looks, it reads what each conversation holds
// that it had not read yet, so nothing that writes in a conversation has to know of it, and one from
// before the search existed is found like the others.

import type { Item } from '@workers-intelligence-commons/harness'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import { saidBy } from '@workers-intelligence-commons/wica-client/said'
import { ok, type Result } from '../result.ts'
import type { Json, SyncLog, SyncStorageFailure } from '../sync/port.ts'
import type { FoundMessage, Reading, SaidMessage, SaidStore, StorageUnavailable } from './port.ts'

/** A conversation, with the journals of it that a person reads. */
export type SearchedRoom = { readonly id: string; readonly journals: readonly string[] }

export type Found = {
  readonly messages: readonly FoundMessage[]
  /** Whether some conversations are not read yet: the same search asked again goes on with them. */
  readonly more: boolean
}

export type SaidSearch = {
  /** The messages of `rooms` that hold every word, the newest first. */
  find(
    rooms: readonly SearchedRoom[],
    words: readonly string[],
    limit: number,
  ): Promise<Result<Found, StorageUnavailable | SyncStorageFailure>>
}

/** The changes of a journal read at once; one with more to read is read whole. */
const CHANGES = 500
/** Journals read at the same time. */
const TOGETHER = 8

const messageIn = (value: Json): SaidMessage | null => {
  const { item } = value as unknown as { readonly item: Item }
  const text = saidBy(item)
  if (text === null) return null
  const someone = (item.meta?.['wake'] as { someone?: { personId: string } } | undefined)?.someone
  const from =
    item.kind === 'text'
      ? ({ by: 'answer', sender: null } as const)
      : item.kind === 'agent_message' && someone === undefined
        ? ({ by: 'agent', sender: item.agent } as const)
        : ({ by: 'person', sender: someone?.personId ?? null } as const)
  return { item: item.id, at: item.at, ...from, text }
}

export function createSaidSearch(options: {
  readonly store: SaidStore
  readonly log: SyncLog
  /** How long one search may read conversations it had not read, in milliseconds. */
  readonly readsFor?: number
  readonly clock?: () => number
}): SaidSearch {
  const { store, log, readsFor = 3000, clock = () => performance.now() } = options
  /** The journals being read, so that two searches at once read each one once. */
  const under = new Map<string, Promise<Result<void, StorageUnavailable | SyncStorageFailure>>>()

  /** What the journal holds that was not read yet; `null` for nothing. */
  const unread = async (
    room: string,
    journal: string,
    from: number | undefined,
  ): Promise<Result<Reading | null, SyncStorageFailure>> => {
    const stream = conversationStream(journal)
    if (from !== undefined) {
      const read = await log.read(stream, from, CHANGES)
      if (!read.ok) return read
      if (read.value.kind === 'changes') {
        const { changes, head } = read.value
        if (changes.length === 0) return ok(null)
        if (changes.length < CHANGES || changes.at(-1)?.position === head) {
          const last = new Map(
            changes.map((change) => [change.key, change.op === 'put' ? change.value : null]),
          )
          const now = [...last].map(([key, value]) => ({
            key,
            message: value === null ? null : messageIn(value),
          }))
          return ok({
            room,
            journal,
            upTo: changes.at(-1)?.position ?? head,
            said: now.flatMap(({ message }) => message ?? []),
            gone: now.flatMap(({ key, message }) => (message === null ? [key] : [])),
          })
        }
      }
    }
    const whole = await log.snapshot(stream)
    if (!whole.ok) return whole
    const { head, entries } = whole.value
    return ok({
      room,
      journal,
      upTo: head,
      said: entries.flatMap(({ value }) => messageIn(value) ?? []),
      gone: from === undefined ? [] : 'all',
    })
  }

  const catchUp = (room: string, journal: string, from: number | undefined) => {
    const going = under.get(journal)
    if (going) return going
    const run = (async () => {
      const reading = await unread(room, journal, from)
      if (!reading.ok) return reading
      return reading.value === null ? ok(undefined) : store.keep(reading.value)
    })().finally(() => under.delete(journal))
    under.set(journal, run)
    return run
  }

  return {
    async find(rooms, words, limit) {
      const all = rooms.flatMap(({ id, journals }) => journals.map((journal) => ({ id, journal })))
      const read = await store.readTo(all.map(({ journal }) => journal))
      if (!read.ok) return read
      // Those already read are nearly up to date, so what they lack is read first.
      const queue = [
        ...all.filter(({ journal }) => read.value.has(journal)),
        ...all.filter(({ journal }) => !read.value.has(journal)),
      ]
      const until = clock() + readsFor
      let failed: StorageUnavailable | SyncStorageFailure | null = null
      let next = 0
      const work = async () => {
        while (failed === null && next < queue.length && clock() < until) {
          const { id, journal } = queue[next++]!
          const done = await catchUp(id, journal, read.value.get(journal))
          if (!done.ok) failed = done.failure
        }
      }
      await Promise.all(Array.from({ length: TOGETHER }, work))
      if (failed !== null) return { ok: false, failure: failed }
      const found = await store.find(
        all.map(({ journal }) => journal),
        words,
        limit,
      )
      return found.ok ? ok({ messages: found.value, more: next < queue.length }) : found
    },
  }
}
