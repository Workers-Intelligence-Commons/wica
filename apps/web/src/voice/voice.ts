// What the voice can do where the person is (ADR 0094), and an answer read aloud one part at a time:
// a new one silences the one before.

import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import type { ClientFailure, VoiceView } from '@workers-intelligence-commons/wica-client'
import { useSyncExternalStore } from 'react'
import { useResource } from '@workers-intelligence-commons/wica-react'

/** A conversation, or `null` for a question not begun yet, and the organization that would pay. */
export type VoiceAt = { readonly room: string | null; readonly organizationId: string | null }

const NONE: VoiceView = { dictates: false, reads: false }

export function useVoice({ room, organizationId }: VoiceAt): VoiceView {
  const read = useResource(
    (client) => client.voice(room, organizationId),
    `${room ?? 'new'}|${organizationId ?? ''}`,
    'voice',
  )
  return read.state === 'ready' ? read.value : NONE
}

type Heard = { readonly item: string; readonly sounds: boolean } | null
let heard: Heard = null
let silence: (() => void) | null = null
const listeners = new Set<() => void>()
const says = (next: Heard) => {
  heard = next
  for (const listener of listeners) listener()
}

/** The answer that is read aloud now, and whether its sound came yet. */
export const useHeard = (): Heard =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => heard,
    () => null,
  )

export const hush = () => silence?.()

/** The sound of one part, played to its end or until `signal`. */
const played = (sound: Blob, signal: AbortSignal, began: () => void) =>
  new Promise<void>((resolve, reject) => {
    const address = URL.createObjectURL(sound)
    const audio = new Audio(address)
    const end = (then: () => void) => {
      audio.pause()
      URL.revokeObjectURL(address)
      then()
    }
    signal.addEventListener('abort', () => end(resolve), { once: true })
    audio.addEventListener('ended', () => end(resolve))
    audio.addEventListener('error', () =>
      end(() => reject(new Error('the sound could not be played'))),
    )
    audio.play().then(began, (cause: unknown) => end(() => reject(cause)))
  })

/**
 * Reads the answer `item` of `conversation` aloud. Each part is asked for when the one before it
 * ends its call, so what is stopped is not paid for beyond the next one.
 */
export async function readAloud(
  client: WicaClient,
  conversation: string,
  item: string,
): Promise<ClientFailure | 'unplayable' | null> {
  hush()
  const over = new AbortController()
  const mine = () => over.abort()
  silence = mine
  says({ item, sounds: false })
  const language = navigator.language.split('-')[0]!.toLowerCase()
  const part = (at: number) => client.readAloud(conversation, { item, part: at, language })
  try {
    let next = part(0)
    for (let at = 0; ; at++) {
      const got = await next
      if (over.signal.aborted) return null
      if (!got.ok) return got.failure
      const { sound, parts } = got.value
      if (at + 1 < parts) next = part(at + 1)
      await played(sound, over.signal, () => says({ item, sounds: true }))
      if (over.signal.aborted || at + 1 >= parts) return null
    }
  } catch {
    return 'unplayable'
  } finally {
    if (silence === mine) {
      silence = null
      says(null)
    }
  }
}
