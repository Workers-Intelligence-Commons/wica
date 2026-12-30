// The files of a conversation, those that calls return and those a person adds to a message, kept
// apart from it (ADR 0072, 0101): the journal names each one, and the model receives at each call
// its words, when it is a written text, or its bytes.

import {
  type Item,
  JournalConflict,
  type ModelPort,
  ModelFailed,
  type ModelRequest,
  type Part,
  type PromiseJournal,
} from '@workers-intelligence-commons/harness'
import { fileOfUri, fileUri } from '@workers-intelligence-commons/wica-client/api'
import { journalOf } from '@workers-intelligence-commons/wica-client/protocol'
import { Effect, Stream } from 'effect'
import type { Files, Naming, StorageUnavailable, StoredFile } from '../files/port.ts'
import { picturesOf } from '../look/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { Shelf } from '../shelf/port.ts'
import { type AgentStore, journalsOf } from './port.ts'

type FilePart = Extract<Part, { type: 'file' }>

/** A file given in its address: its media type, then its bytes. */
const DATA = /^data:([^,]*);base64,(.*)$/su

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'video/mp4': 'mp4',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/json': 'json',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'text/html': 'html',
}

const nameFor = (mediaType: string) => {
  const extension = EXTENSIONS[mediaType.split(';')[0]?.trim().toLowerCase() ?? '']
  return extension === undefined ? 'file' : `file.${extension}`
}

/** The bytes the address of `part` holds, or `null` when it holds none. */
function bytesIn(part: FilePart): Uint8Array<ArrayBuffer> | null {
  const data = DATA.exec(part.uri)?.[2]
  if (data === undefined) return null
  try {
    return Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

/** `item` with each of its parts as `change` gives it. */
async function withParts(item: Item, change: (part: Part) => Promise<Part>): Promise<Item> {
  if (item.kind === 'tool_result' || item.kind === 'tool_outcome')
    return { ...item, output: await Promise.all(item.output.map(change)) }
  if (item.kind === 'message' || item.kind === 'agent_message' || item.kind === 'context')
    return { ...item, parts: await Promise.all(item.parts.map(change)) }
  return item
}

const partsOf = (item: Item): readonly Part[] =>
  'output' in item && Array.isArray(item.output)
    ? item.output
    : 'parts' in item && Array.isArray(item.parts)
      ? item.parts
      : []

/** The kept files that the results and the messages in `items` name. */
export const filesIn = (items: readonly Item[]): string[] =>
  items.flatMap((item) =>
    partsOf(item).flatMap((part) => {
      const id = part.type === 'file' ? fileOfUri(part.uri) : null
      return id === null ? [] : [id]
    }),
  )

/** `items` naming the file `copies` gives for each one they name. */
export const withCopies = (items: readonly Item[], copies: ReadonlyMap<string, string>) =>
  Promise.all(
    items.map((item) =>
      withParts(item, async (part) => {
        const copy = part.type === 'file' ? copies.get(fileOfUri(part.uri) ?? '') : undefined
        return copy === undefined ? part : ({ ...part, uri: fileUri(copy) } as Part)
      }),
    ),
  )

/**
 * `journal`, which keeps in `files` what a call returned as a file, and names it in the item it
 * writes. A file that the store cannot take stays in the item: the call ran, and running it again
 * to keep its file could act twice. One past a limit gives its place to words that say so.
 */
export function filedJournal(
  journal: PromiseJournal,
  deps: {
    readonly files: Files
    readonly store: Pick<AgentStore, 'conversation'>
    /** Told of a file that stayed in the journal because the store did not take it. */
    readonly unkept: (cause: unknown) => void
  },
): PromiseJournal {
  const { files, unkept } = deps
  return {
    read: (id) => journal.read(id),
    setMeta: (id, itemId, meta) => journal.setMeta(id, itemId, meta),
    async append(id, expectedLast, items) {
      const holds = items.some(
        (item) =>
          (item.kind === 'tool_result' || item.kind === 'tool_outcome') &&
          item.output.some((part) => part.type === 'file' && DATA.test(part.uri)),
      )
      if (!holds) return journal.append(id, expectedLast, items)
      const { conversationId } = journalOf(id)
      const found = await deps.store.conversation(conversationId)
      // A journal written before its conversation exists has no person to keep files for.
      const owner = found.ok ? found.value?.owner : undefined
      if (owner === undefined) return journal.append(id, expectedLast, items)
      const added: StoredFile[] = []
      // A store that did not take one file may be silent: the turn does not wait for it again.
      let down = false
      const keep = async (part: Part): Promise<Part> => {
        const bytes = part.type === 'file' ? bytesIn(part) : null
        if (down || part.type !== 'file' || bytes === null) return part
        const kept = await files.add(
          {
            person: owner,
            conversationId,
            origin: 'call',
            name: nameFor(part.mediaType),
            mediaType: part.mediaType,
            size: bytes.length,
          },
          new Blob([bytes]).stream(),
        )
        if (kept.ok) {
          added.push(kept.value)
          return { ...part, uri: fileUri(kept.value.id) }
        }
        const about = `[A file of type ${part.mediaType} and ${bytes.length} bytes was returned here. Wica did not keep it, because`
        // Whoever may read the conversation reads this, so it does not say how much the person keeps.
        if (kept.failure._tag === 'FilesFull')
          return {
            type: 'text',
            text: `${about} with it the files of this conversation's owner would take more than the ${kept.failure.most} bytes this Wica keeps for each person. They see what they use in Settings, under Your data, and make room by erasing for good conversations or files on their shelves.]`,
          }
        if (kept.failure._tag !== 'TooLarge') {
          down = true
          unkept(kept.failure)
          return part
        }
        return {
          type: 'text',
          text: `${about} it keeps files of ${kept.failure.maxBytes} bytes at most.]`,
        }
      }
      const kept: Item[] = []
      for (const item of items) kept.push(await withParts(item, keep))
      try {
        await journal.append(id, expectedLast, kept)
      } catch (cause) {
        // Nothing names the files of an item refused. Any other failure may have written the item,
        // so its files wait until Wica reads the journal again.
        if (cause instanceof JournalConflict) for (const file of added) await files.remove(file)
        throw cause
      }
    },
  }
}

/** The most characters of written files that one call gives the model, which reads them all again. */
export const MODEL_FILE_WORDS = 100_000

/** What is never read as words, so that its bytes are not looked at for nothing. */
const NOT_WORDS = /^(?:image|audio|video|font)\/|^application\/(?:pdf|zip|gzip|x-tar)$/u

/** What `bytes` say when they are written words, whatever type the file claims; `null` otherwise. */
function wordsIn(mediaType: string, bytes: Uint8Array): string | null {
  if (NOT_WORDS.test(mediaType) || bytes.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** The base64 of `bytes`, in runs that a call can take as arguments. */
function base64(bytes: Uint8Array): string {
  let text = ''
  // A multiple of three, so that each run ends without padding.
  for (let at = 0; at < bytes.length; at += 24_576)
    text += btoa(String.fromCharCode(...bytes.subarray(at, at + 24_576)))
  return text
}

/**
 * The most bytes of files that one call gives the model, which holds them in memory several times
 * over as it writes the request, where a server may have little.
 */
export const MODEL_FILE_BYTES = 16_000_000

const said = (text: string): Part => ({ type: 'text', text })

const lost = (part: FilePart) =>
  said(`[A file of type ${part.mediaType}, which Wica no longer has.]`)

/**
 * `model`, which receives the bytes of the kept files that its request names, the latest first
 * within `MODEL_FILE_BYTES`, and words in place of the others. Only those of the conversation
 * `conversationId`, and of the channel it is a seat in, are read: an address written in a message
 * opens nobody else's.
 */
export function withFiles(
  model: ModelPort,
  conversationId: string,
  files: Files,
  channel?: string,
): ModelPort {
  const mine = async (id: string) => {
    const found = await files.find(id)
    if (!found.ok) throw found.failure
    const of = found.value?.conversationId
    return of != null && (of === conversationId || of === channel) ? found.value : null
  }
  /** What `file` says when it is written words, up to `room` characters, or its bytes in `part`. */
  async function whole(part: FilePart, file: StoredFile, room: number): Promise<Part> {
    const opened = await files.open(file)
    if (!opened.ok) throw opened.failure
    if (opened.value === null) return lost(part)
    const bytes = new Uint8Array(await new Response(opened.value).arrayBuffer())
    const words = wordsIn(part.mediaType, bytes)
    if (words === null) return { ...part, uri: `data:${part.mediaType};base64,${base64(bytes)}` }
    if (words.length <= room) return said(words)
    return said(
      `${words.slice(0, room)}\n[The file goes on for ${words.length - room} more characters, which are not given to you. Say so when the answer may depend on them.]`,
    )
  }
  async function filled(request: ModelRequest): Promise<ModelRequest> {
    const parts = request.view.flatMap((entry) =>
      'output' in entry ? entry.output : 'parts' in entry ? entry.parts : [],
    )
    const given = new Map<Part, readonly Part[]>()
    let left = MODEL_FILE_BYTES
    let room = MODEL_FILE_WORDS
    // One after the other, so that no more than one is being read.
    for (const part of parts.toReversed()) {
      const id = part.type === 'file' ? fileOfUri(part.uri) : null
      if (part.type !== 'file' || id === null) continue
      const file = await mine(id)
      if (file === null) {
        given.set(part, [lost(part)])
        continue
      }
      // A person knows their file by its name, and a tool that keeps it needs its identifier.
      const named =
        file.origin === 'person' ? [said(`[File ${JSON.stringify(file.name)}, id ${id}]`)] : []
      if (file.size > left)
        given.set(part, [
          ...named,
          said(
            `[A file of type ${part.mediaType} and ${file.size} bytes is kept here. It is not given to you, because the files of one call are limited to ${MODEL_FILE_BYTES} bytes and the latest come first.]`,
          ),
        ])
      else {
        left -= file.size
        const read = await whole(part, file, room)
        if (read.type === 'text') room = Math.max(0, room - read.text.length)
        given.set(part, [...named, read])
      }
    }
    if (given.size === 0) return request
    const of = (part: Part) => given.get(part) ?? [part]
    return {
      ...request,
      view: request.view.map((entry) =>
        'output' in entry
          ? { ...entry, output: entry.output.flatMap(of) }
          : 'parts' in entry
            ? { ...entry, parts: entry.parts.flatMap(of) }
            : entry,
      ),
    }
  }
  return {
    ...model,
    stream: (request) =>
      Stream.unwrap(
        Effect.map(
          Effect.tryPromise({
            try: () => filled(request),
            catch: () =>
              new ModelFailed({
                message: 'a file of the conversation could not be read',
                retryable: true,
              }),
          }),
          (ready) => model.stream(ready),
        ),
      ),
  }
}

/**
 * What a conversation names now, in every journal it may have, on its shelf (ADR 0073) and on the
 * wall of its room (ADR 0108).
 */
export const namingOf =
  (
    store: Pick<AgentStore, 'conversation'>,
    journal: Pick<PromiseJournal, 'read'>,
    shelf: Pick<Shelf, 'filesOf'>,
  ) =>
  async (conversationId: string): Promise<Result<Naming, StorageUnavailable>> => {
    const found = await store.conversation(conversationId)
    if (!found.ok) return fail({ _tag: 'StorageUnavailable', cause: found.failure })
    if (found.value === null) return ok({ exists: false, names: new Set() })
    const onShelf = await shelf.filesOf(conversationId)
    if (!onShelf.ok) return onShelf
    const names = new Set([...onShelf.value, ...picturesOf(found.value.look)])
    try {
      for (const id of journalsOf(found.value))
        for (const file of filesIn(await journal.read(id))) names.add(file)
    } catch (cause) {
      return fail({ _tag: 'StorageUnavailable', cause })
    }
    return ok({ exists: true, names })
  }
