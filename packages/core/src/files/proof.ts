// What Wica proves of the places of the files before it trusts one with them or removes anything
// (ADR 0080): that two stores are one place, whatever their addresses, and that a file is whole.

import { ok, type Result } from '../result.ts'
import type { Bytes, ObjectStore, StorageUnavailable } from './port.ts'

const TEXT = 'Wica looks for this through its other places.'

/** Puts a small object in `objects`, whose key only this call knows. */
export async function leaveWitness(
  objects: ObjectStore,
): Promise<Result<string, StorageUnavailable>> {
  const key = `check-${crypto.randomUUID()}`
  const put = await objects.put(key, new Blob([TEXT]).stream(), TEXT.length)
  return put.ok ? ok(key) : put
}

/** Whether `objects` gives something under `key`, which is not read. */
export async function holds(
  objects: ObjectStore,
  key: string,
): Promise<Result<boolean, StorageUnavailable>> {
  const found = await objects.get(key)
  if (!found.ok) return found
  await found.value?.cancel().catch(() => undefined)
  return ok(found.value !== null)
}

/** Whether what is written through `one` is there through `other`: they are then one place. */
export async function onePlace(
  one: ObjectStore,
  other: ObjectStore,
): Promise<Result<boolean, StorageUnavailable>> {
  const key = await leaveWitness(one)
  if (!key.ok) return key
  const seen = await holds(other, key.value)
  const removed = await one.remove(key.value)
  return seen.ok && !removed.ok ? removed : seen
}

/** Whether both give the same bytes, read to their end. It throws when one breaks off. */
export async function sameBytes(one: Bytes, other: Bytes): Promise<boolean> {
  const readers = [one.getReader(), other.getReader()] as const
  /** What each gave that the other has not matched yet. */
  const rest = [new Uint8Array(), new Uint8Array()] as [Uint8Array, Uint8Array]
  const ended = [false, false] as [boolean, boolean]
  const fill = async (at: 0 | 1) => {
    while (rest[at].length === 0 && !ended[at]) {
      const { done, value } = await readers[at].read()
      if (done) ended[at] = true
      else rest[at] = value
    }
  }
  try {
    for (;;) {
      await Promise.all([fill(0), fill(1)])
      const size = Math.min(rest[0].length, rest[1].length)
      if (size === 0) return rest[0].length === rest[1].length
      for (let at = 0; at < size; at++) if (rest[0][at] !== rest[1][at]) return false
      rest[0] = rest[0].subarray(size)
      rest[1] = rest[1].subarray(size)
    }
  } finally {
    for (const reader of readers) await reader.cancel().catch(() => undefined)
  }
}
