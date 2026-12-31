// The shelf of the room on screen (ADR 0073), for whatever in the room points at a thing on it: a
// page of the conversation, a step that wrote a text, a message.

import type { ShelfState } from '@workers-intelligence-commons/wica-react'
import type { PassageRef } from '@workers-intelligence-commons/wica-client/passage'
import { createContext, useContext } from 'react'
import { clock, dates, wholeDay } from '../language/format.ts'
import { say } from '../language/i18n.ts'

export type ShelfPlace = ShelfState & {
  readonly room: string
  /** Whether the person may change it: a Viewer of the room's organization only reads. */
  readonly changes: boolean
  /** The thing open beside the conversation. */
  readonly open: string | null
  /** Opens a thing beside the conversation, or goes back to the whole shelf with `null`. */
  readonly show: (thing: string | null) => void
  /** Opens a text at a passage that a message comments on, and marks it there. */
  readonly point: (passage: PassageRef) => void
  /** The passage the person pressed last, again each time they press; `null` once they go on. */
  readonly pointed: Pointed | null
  readonly unpoint: () => void
  /** The folders open on the shelf, which stay so while a thing of theirs is read. */
  readonly unfolded: ReadonlySet<string>
  readonly unfold: (folders: ReadonlySet<string>) => void
}

export type Pointed = { readonly passage: PassageRef }

/** `null` in a room without a shelf, as a guest's. */
export const ShelfContext = createContext<ShelfPlace | null>(null)

export const useShelfPlace = () => useContext(ShelfContext)

/** How many things a shelf holds before it offers to look for one. */
export const MANY = 8

type Named = { readonly name: string; readonly excerpt: string }

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()

/** Whether the words looked for are all in the name or in the first words of a thing. */
export function isFound(thing: Named, sought: string): boolean {
  const held = plain(`${thing.name} ${thing.excerpt}`)
  return plain(sought)
    .split(/\s+/u)
    .every((word) => held.includes(word))
}

/** A name for a text nobody named, from its first line; `null` when it has no word yet. */
export function nameFrom(text: string): string | null {
  const line = text
    .split('\n')
    .map((l) => l.replace(/^[\s>#*+-]+(?:\[[ xX]\]\s*)?|[*_`#]+/gu, '').trim())
    .find((l) => l !== '')
  if (line === undefined) return null
  if (line.length <= 60) return line
  const cut = line.slice(0, 60)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 60)}…`
}

const dayOfYear = dates({ day: 'numeric', month: 'long' })

/** When something was, as short as it stays clear: the time today, the day before that. */
export function whenOf(at: string, now = new Date()): string {
  const date = new Date(at)
  const time = clock(date)
  if (date.toDateString() === now.toDateString()) return say('shelf:todayAt', { time })
  const day = date.getFullYear() === now.getFullYear() ? dayOfYear(date) : wholeDay(date)
  return say('shelf:dayAt', { day, time })
}
