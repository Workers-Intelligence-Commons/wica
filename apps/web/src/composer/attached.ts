// The files the person added to a message they are writing. They stay on this device until the
// message is sent, so that one they take back was never given to anyone, and they stay with their
// message while the person visits other rooms.

import {
  type ClientFailure,
  isPassing,
  type Part,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { fileUri } from '@workers-intelligence-commons/wica-client/api'
import { useSyncExternalStore } from 'react'

export type Attached = {
  readonly id: string
  readonly file: File
  /** Where the page draws an image from; `null` for any other file. */
  readonly picture: string | null
}

const NONE: readonly Attached[] = []
const places = new Map<string, readonly Attached[]>()
/** What Wica already holds, by room and file, so that a message sent again adds nothing twice. */
const held = new Map<string, Part>()
const listeners = new Set<() => void>()

const put = (place: string, files: readonly Attached[]) => {
  if (files.length === 0) places.delete(place)
  else places.set(place, files)
  for (const tell of listeners) tell()
}
const at = (place: string) => places.get(place) ?? NONE

/** The images every browser draws. */
const DRAWN = /^image\/(?:png|jpeg|gif|webp|avif|bmp)$/u

export function attach(place: string, files: Iterable<File>) {
  const added = Array.from(files, (file) => ({
    id: crypto.randomUUID(),
    file,
    picture: DRAWN.test(file.type) ? URL.createObjectURL(file) : null,
  }))
  put(place, [...at(place), ...added])
}

/** Takes `files` off the message, once they are sent or when the person removes one. */
export function detach(place: string, files: readonly Attached[]) {
  const gone = new Set(files.map(({ id }) => id))
  for (const { picture } of files) if (picture !== null) URL.revokeObjectURL(picture)
  put(
    place,
    at(place).filter(({ id }) => !gone.has(id)),
  )
}

export const useAttached = (place: string | undefined) =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell)
      return () => void listeners.delete(tell)
    },
    () => (place === undefined ? NONE : at(place)),
    () => NONE,
  )

const hashOf = async (file: File) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

/**
 * Gives `files` to `room`, and the parts of the message that name them there. When Wica refuses one,
 * those already given are taken back: a message that never leaves would keep their room for good.
 */
export async function give(
  client: WicaClient,
  room: string,
  files: readonly Attached[],
): Promise<
  | { readonly ok: true; readonly value: readonly Part[] }
  | { readonly ok: false; readonly failure: ClientFailure; readonly file: string }
> {
  const parts: Part[] = []
  const given: { readonly key: string; readonly id: string }[] = []
  for (const { id, file } of files) {
    const key = `${room} ${id}`
    let part = held.get(key)
    if (part === undefined) {
      const added = await client.addFile(room, file.name, file, id)
      if (!added.ok) {
        if (!isPassing(added.failure))
          for (const it of given) {
            held.delete(it.key)
            await client.removeFile(it.id)
          }
        return { ...added, file: file.name }
      }
      given.push({ key, id: added.value.id })
      const { mediaType } = added.value
      part = { type: 'file', uri: fileUri(added.value.id), mediaType, sha256: await hashOf(file) }
      held.set(key, part)
    }
    parts.push(part)
  }
  return { ok: true, value: parts }
}

/** Where a conversation stood when a message left: its last item, and the branch shown. */
type Stood = { readonly after: string | null; readonly branch: string }

/** The last message with files of each room that Wica did not say it took: it may have arrived. */
const unsure = new Map<
  string,
  { readonly id: string; readonly said: string; readonly stood: Stood | undefined }
>()

/**
 * What Wica knows a message with files by. Its words and files stay in the field when Wica does not
 * say that it took them, so the same ones sent again are the same message, which arrives once
 * (ADR 0105). It is then looked for in the conversation from where that one stood at the first
 * try, since it may be there already.
 */
export async function nameOf(
  client: WicaClient,
  room: string,
  parts: readonly Part[],
  stood?: Stood,
): Promise<{ readonly id: string; readonly again?: true; readonly stood: Stood | undefined }> {
  const before = unsure.get(room)
  return before?.said === JSON.stringify(parts)
    ? { id: before.id, again: true, stood: before.stood }
    : { id: await client.messageId(room, { parts }), stood }
}

/** Remembers how the message left when Wica did not say what became of it. */
export function tried(
  room: string,
  parts: readonly Part[],
  { id, stood }: { readonly id: string; readonly stood: Stood | undefined },
  sent: { readonly ok: true } | { readonly ok: false; readonly failure: ClientFailure },
) {
  if (sent.ok) unsure.delete(room)
  else if (isPassing(sent.failure)) unsure.set(room, { id, said: JSON.stringify(parts), stood })
}
