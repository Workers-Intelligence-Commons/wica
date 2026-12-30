// Keeps the bytes of the files and their records together (ADR 0072). The record comes first and
// goes last, so whatever stops half-way leaves a record from which `clear` and `settle` finish.

import { fail, ok, type Result } from '../result.ts'
import type {
  AddFailure,
  Allowance,
  Bytes,
  Files,
  FilesFull,
  FileState,
  FileStore,
  NewFile,
  ObjectStore,
  Places,
  StorageUnavailable,
  StoredFile,
} from './port.ts'

/** How long the bytes of a file may take to arrive. */
export const ARRIVAL_MS = 3_600_000
/** The age from which a file that is not settled is looked at: well after its bytes may arrive. */
export const UNSETTLED_MS = 86_400_000
const PAGE = 100

const isWhole = ({ state }: StoredFile) => state === 'waiting' || state === 'kept'

/**
 * Passes on `size` bytes and fails on any other count. The last chunk waits for the end, so a
 * store never receives a whole object of a body that is too long.
 */
export function exactly(size: number, wrong: () => void) {
  let seen = 0
  let last: Uint8Array<ArrayBuffer> | null = null
  const refuse = () => {
    wrong()
    throw new Error(`the file is not of ${size} bytes`)
  }
  return new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      seen += chunk.length
      if (seen > size) refuse()
      if (last) controller.enqueue(last)
      last = chunk
    },
    flush(controller) {
      if (seen !== size) refuse()
      if (last) controller.enqueue(last)
    },
  })
}

/** A system names a file in 255 bytes at most, and an export adds the identifier to the name. */
const NAME_BYTES = 200

const bytesOf = (text: string) => new TextEncoder().encode(text).length

/** A name that a header and a folder can hold: one line, no path, cut before its extension. */
function nameOf(name: string): string {
  const line = new TextDecoder()
    .decode(new TextEncoder().encode(name))
    .replaceAll(/[\p{Cc}\p{Cf}/\\]+/gu, ' ')
    .trim()
  if (bytesOf(line) <= NAME_BYTES) return line || 'file'
  const extension = /\.[\w-]{1,20}$/u.exec(line)?.[0] ?? ''
  let cut = ''
  let left = NAME_BYTES - extension.length
  for (const character of line) {
    left -= bytesOf(character)
    if (left < 0) break
    cut += character
  }
  return cut + extension
}

/** The identifier of the file `parts` name, the same every time. */
async function idFrom(...parts: readonly string[]): Promise<string> {
  const text = new TextEncoder().encode(parts.join('\n'))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', text))
  return [...digest.subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function all(
  files: readonly StoredFile[],
  work: (file: StoredFile) => Promise<Result<unknown, StorageUnavailable>>,
): Promise<Result<void, StorageUnavailable>> {
  let outcome: Result<void, StorageUnavailable> = ok(undefined)
  for (const file of files) {
    const done = await work(file)
    if (!done.ok) outcome = done
  }
  return outcome
}

const unknownPlace = (place: string): ObjectStore => {
  const gone = async () =>
    fail({ _tag: 'StorageUnavailable', cause: `Wica knows no place ${place} for files` } as const)
  return { put: gone, get: gone, remove: gone }
}

export function createFiles(deps: {
  readonly places: Places
  readonly records: FileStore
  readonly now: () => Date
  /** The largest file kept now. */
  readonly maxBytes: () => number
  /** What the files of one person may take together now (ADR 0110); no limit when absent or `null`. */
  readonly personMaxBytes?: () => number | null
  /** The one person whose files these are, when each person's agents live apart; absent, everyone's. */
  readonly person?: string
  /** Whether this server reaches another place than the others now (ADR 0080). */
  readonly apart?: () => Promise<boolean>
}): Files {
  const { places, records, now, maxBytes, person, apart } = deps
  /** The store of `place`; one this Wica no longer knows fails as one that does not answer. */
  const at = (place: string): ObjectStore => places.at(place) ?? unknownPlace(place)
  const mine = (file: StoredFile) => person === undefined || file.person === person

  /** The bytes that began before this no longer arrive. */
  const arrivingSince = () => new Date(now().getTime() - ARRIVAL_MS)

  /** What `file` must fit in; nothing without a limit. */
  function allowanceFor({ person: of, size }: NewFile): Allowance | undefined {
    const most = deps.personMaxBytes?.() ?? null
    if (most === null || of === null) return undefined
    return { person: of, size, most, arrivingSince: arrivingSince() }
  }

  /** Why a file that did not fit was refused. */
  async function full({
    person: of,
    size,
    most,
    arrivingSince: since,
  }: Allowance): Promise<{ readonly ok: false; readonly failure: StorageUnavailable | FilesFull }> {
    const used = await records.used(of, since)
    return used.ok ? fail({ _tag: 'FilesFull', size, used: used.value, most } as const) : used
  }

  /** Puts the bytes of a file whose record is `arriving`, then says it is whole. */
  async function receive(file: StoredFile, body: Bytes): Promise<Result<StoredFile, AddFailure>> {
    let wrong = false
    const checked = body.pipeThrough(
      exactly(file.size, () => (wrong = true)),
      { signal: AbortSignal.timeout(ARRIVAL_MS) },
    )
    const put = await at(file.place).put(file.id, checked, file.size)
    if (put.ok) {
      const whole = await records.move(file.id, { from: ['arriving'] }, { state: 'waiting' })
      if (!whole.ok) return whole
      if (whole.value) return ok({ ...file, state: 'waiting' })
      // The same copy asked twice at once may have arrived first.
      const found = await records.get(file.id)
      if (!found.ok) return found
      if (found.value && isWhole(found.value)) return ok(found.value)
    }
    // It failed, or was removed as it arrived. The record stays for `clear`, since the store may
    // still finish what it began. A store that failed is asked nothing more, as it may be silent.
    const left = await records.move(
      file.id,
      // The same file sent again since then has begun later, and goes on.
      { from: ['arriving', 'leaving'], before: file.createdAt },
      { state: 'leaving', name: '' },
    )
    if (put.ok && left.ok) {
      // The record itself is gone when the place was forgotten before the last bytes came.
      const gone = left.value ? ok(null) : await records.get(file.id)
      if (gone.ok && gone.value === null) await at(file.place).remove(file.id)
    }
    if (wrong) return fail({ _tag: 'WrongSize' })
    return put.ok ? fail({ _tag: 'StorageUnavailable', cause: 'the file was removed' }) : put
  }

  /** The bytes of a file, from its copy when its place does not give them. */
  async function open(file: StoredFile): Promise<Result<Bytes | null, StorageUnavailable>> {
    const found = await at(file.place).get(file.id)
    if ((found.ok && found.value !== null) || file.copy === null) return found
    const copy = await at(file.copy).get(file.id)
    return copy.ok && copy.value !== null ? copy : found
  }

  async function remove(file: StoredFile): Promise<Result<void, StorageUnavailable>> {
    const leaving = await records.move(
      file.id,
      { from: ['arriving', 'waiting', 'kept', 'leaving', 'lost'] },
      { state: 'leaving', name: '' },
    )
    if (!leaving.ok) return leaving
    // Read again now that no copy can be added: the file may have changed place since it was read.
    const last = await records.get(file.id)
    if (!last.ok) return last
    const { place, copy } = last.value ?? file
    let gone = true
    for (const where of copy === null ? [place] : [place, copy]) {
      const store = places.at(where)
      // In a service Wica left, it stays `leaving`, and `clear` removes it once Wica is back there.
      if (store === null) gone = false
      const removed = await store?.remove(file.id)
      if (removed && !removed.ok) return removed
    }
    // Bytes that may still be arriving would come back with no record.
    const settled = isWhole(file) || file.createdAt.getTime() <= now().getTime() - UNSETTLED_MS
    return settled && gone ? records.remove(file.id) : ok(undefined)
  }

  /** Does `work` on each file due; one that fails does not stop the others. */
  async function eachDue(
    states: readonly FileState[],
    work: (page: readonly StoredFile[]) => Promise<Result<void, StorageUnavailable>>,
  ): Promise<Result<void, StorageUnavailable>> {
    const before = new Date(now().getTime() - UNSETTLED_MS)
    const whose = person === undefined ? {} : { person }
    let outcome: Result<void, StorageUnavailable> = ok(undefined)
    for (let after = ''; ;) {
      const page = await records.due({ states, before, after, limit: PAGE, ...whose })
      if (!page.ok) return page
      const done = await work(page.value)
      if (!done.ok) outcome = done
      const last = page.value.at(-1)
      if (last === undefined || page.value.length < PAGE) return outcome
      after = last.id
    }
  }

  const arriving = (file: NewFile, id: string): StoredFile => ({
    ...file,
    id,
    name: nameOf(file.name),
    state: 'arriving',
    createdAt: now(),
    place: places.current(),
    copy: null,
  })

  /**
   * Writes down that `made` arrives, whose identifier is the same however many times it is asked: the
   * file itself when it is whole already, and otherwise `arriving`, for its bytes to be received.
   */
  async function beginOnce(
    made: StoredFile,
  ): Promise<Result<StoredFile, StorageUnavailable | FilesFull>> {
    const within = allowanceFor(made)
    const found = await records.get(made.id)
    if (!found.ok) return found
    if (found.value === null) {
      const inserted = await records.insert(made, within)
      if (!inserted.ok) return inserted
      return !inserted.value && within !== undefined ? full(within) : ok(made)
    }
    if (found.value.state === 'kept') return ok(found.value)
    // It waits again from now, so that no `settle` under way takes it.
    const still = await records.move(
      made.id,
      { from: ['waiting'] },
      { state: 'waiting', createdAt: made.createdAt },
    )
    if (!still.ok) return still
    if (still.value) return ok({ ...found.value, state: 'waiting', createdAt: made.createdAt })
    // What an earlier removal left in a second place goes first: the new record names one.
    const second = found.value.copy
    if (second !== null) {
      const removed = await at(second).remove(made.id)
      if (!removed.ok) return removed
    }
    const { name, createdAt, place } = made
    const again = await records.move(
      made.id,
      { from: ['arriving', 'leaving', 'lost'], ...(within === undefined ? {} : { within }) },
      { state: 'arriving', name, createdAt, place, copy: null },
    )
    if (!again.ok) return again
    if (again.value) return ok(made)
    // It did not fit, unless another request changed the record meanwhile.
    if (within !== undefined) {
      const refused = await full(within)
      const { failure } = refused
      if (failure._tag !== 'FilesFull' || failure.used + failure.size > failure.most) return refused
    }
    return fail({ _tag: 'StorageUnavailable', cause: 'the file changed' })
  }

  return {
    get maxBytes() {
      return maxBytes()
    },
    async add(file, body, upload) {
      const most = maxBytes()
      if (file.size > most) return fail({ _tag: 'TooLarge', maxBytes: most })
      if (await apart?.()) {
        await body.cancel()
        return fail({ _tag: 'FilesApart' })
      }
      if (upload !== undefined) {
        const id = await idFrom('upload', upload.by, file.conversationId ?? '', upload.id)
        const begun = await beginOnce(arriving(file, id))
        if (begun.ok && !isWhole(begun.value)) return receive(begun.value, body)
        await body.cancel()
        return begun
      }
      const made = arriving(file, crypto.randomUUID())
      const within = allowanceFor(made)
      const inserted = await records.insert(made, within)
      if (!inserted.ok) return inserted
      if (inserted.value || within === undefined) return receive(made, body)
      await body.cancel()
      return full(within)
    },
    async find(id, whose) {
      const found = await records.get(id)
      if (!found.ok || found.value === null) return found
      return ok(
        isWhole(found.value) && (whose === 'anyone' || mine(found.value)) ? found.value : null,
      )
    },
    async of(conversationIds) {
      const found = await records.of(conversationIds)
      return found.ok ? ok(found.value.filter((file) => isWhole(file) && mine(file))) : found
    },
    open,
    remove,
    async forget(conversationIds) {
      const found = await records.of(conversationIds)
      if (!found.ok) return found
      // It stops at the first failure: a silent store would hold the erasure once for each file.
      for (const file of found.value.filter(mine)) {
        const removed = await remove(file)
        if (!removed.ok) return removed
      }
      return ok(undefined)
    },
    async copy(file, to) {
      const id = await idFrom(file.id, to.conversationId)
      const begun = await beginOnce(arriving({ ...file, ...to }, id))
      if (!begun.ok) return begun
      if (isWhole(begun.value)) return ok(begun.value)
      const bytes = await open(file)
      if (!bytes.ok) return bytes
      if (bytes.value === null)
        return fail({ _tag: 'StorageUnavailable', cause: `the file ${file.id} is gone` })
      const received = await receive(begun.value, bytes.value)
      return received.ok ? received : fail({ _tag: 'StorageUnavailable', cause: received.failure })
    },
    async space(of) {
      const most = deps.personMaxBytes?.() ?? null
      if (most === null) return ok(null)
      const used = await records.used(of, arrivingSince())
      return used.ok ? ok({ used: used.value, most }) : used
    },
    clear: () =>
      eachDue(['arriving', 'leaving'], (page) =>
        all(page, async (file) => {
          const before = new Date(now().getTime() - UNSETTLED_MS)
          const leaving = await records.move(
            file.id,
            { from: ['arriving', 'leaving'], before },
            { state: 'leaving', name: '' },
          )
          return leaving.ok && leaving.value ? remove(file) : leaving
        }),
      ),
    settle: (naming) =>
      eachDue(['waiting'], async (page) => {
        const conversations = new Set(page.map((file) => file.conversationId))
        let outcome: Result<void, StorageUnavailable> = ok(undefined)
        for (const conversationId of conversations) {
          const files = page.filter((file) => file.conversationId === conversationId)
          const named =
            conversationId === null
              ? ok({ exists: false, names: new Set<string>() })
              : await naming(conversationId)
          const done = named.ok
            ? await all(files, async (file) => {
                const { exists, names } = named.value
                const held = exists && (file.origin === 'person' || names.has(file.id))
                const before = new Date(now().getTime() - UNSETTLED_MS)
                const moved = await records.move(
                  file.id,
                  { from: ['waiting'], before },
                  held ? { state: 'kept' } : { state: 'leaving', name: '' },
                )
                return moved.ok && moved.value && !held ? remove(file) : moved
              })
            : named
          if (!done.ok) outcome = done
        }
        return outcome
      }),
  }
}

/**
 * Writes, reads and removes one small object, so that a server whose store does not answer or
 * refuses its key stops as it starts.
 */
export async function checkObjects(
  objects: ObjectStore,
): Promise<Result<void, StorageUnavailable>> {
  const key = `check-${crypto.randomUUID()}`
  const text = 'Wica checks that it can keep files here.'
  const put = await objects.put(key, new Blob([text]).stream(), text.length)
  if (!put.ok) return put
  const got = await objects.get(key)
  const read = got.ok && got.value ? await new Response(got.value).text().catch(() => null) : null
  const removed = await objects.remove(key)
  if (!got.ok) return got
  if (read !== text)
    return fail({ _tag: 'StorageUnavailable', cause: 'it did not give back what it was given' })
  if (!removed.ok) return removed
  // A key that may not list a bucket is refused for a missing object, which would hide a lost file.
  const gone = await objects.get(key)
  if (!gone.ok) return gone
  if (gone.value === null) return ok(undefined)
  await gone.value.cancel()
  return fail({ _tag: 'StorageUnavailable', cause: 'it still gives a file that was removed' })
}
