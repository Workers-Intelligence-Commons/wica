// The passages of a text that the message being written comments on (ADR 0073), each with what is
// said about it. The last one goes with the message's own field; those before it have theirs. Pure of
// React, so that a test can drive it.

import {
  messageOf,
  type PassageRef,
  type Stretch,
} from '@workers-intelligence-commons/wica-client/passage'

export type Comments = {
  /** What is written already, in its order. */
  readonly before: readonly Stretch[]
  /** What the words of the field are about. */
  readonly about: PassageRef | null
}

export const NO_COMMENTS: Comments = { before: [], about: null }

const isSame = (a: PassageRef | null, b: PassageRef) =>
  a !== null && a.thing === b.thing && a.start === b.start && a.words === b.words

const joined = (...texts: readonly string[]) =>
  texts
    .map((text) => text.trim())
    .filter((text) => text !== '')
    .join('\n\n')

/** Comments and the words of the field, after a change of both. */
export type Written = { readonly comments: Comments; readonly field: string }

/** Goes on about `ref`: what the field held stays before it. */
export function commentedOn({ comments, field }: Written, ref: PassageRef): Written {
  if (isSame(comments.about, ref)) return { comments, field }
  const { about, before } = comments
  const written = about === null && field.trim() === '' ? [] : [{ about, text: field.trim() }]
  return { comments: { before: [...before, ...written], about: ref }, field: '' }
}

/** Removes the passage at `index`, the last one being the field's; the words about it stay. */
export function withoutPassage({ comments, field }: Written, index: number): Written {
  const all = [...comments.before, { about: comments.about, text: field }]
  const removed = all[index]
  if (removed === undefined) return { comments, field }
  const previous = all[index - 1]
  if (previous === undefined) all[index] = { ...removed, about: null }
  else all.splice(index - 1, 2, { ...previous, text: joined(previous.text, removed.text) })
  const last = all.at(-1)!
  const before = all.slice(0, -1).filter(({ about, text }) => about !== null || text.trim() !== '')
  return { comments: { before, about: last.about }, field: last.text }
}

export const withText = (comments: Comments, index: number, text: string): Comments => ({
  ...comments,
  before: comments.before.map((it, i) => (i === index ? { ...it, text } : it)),
})

export const messageWith = ({ comments, field }: Written): string =>
  messageOf([...comments.before, { about: comments.about, text: field }])

const stretchesIn = ({ comments, field }: Written): readonly Stretch[] => [
  ...comments.before,
  { about: comments.about, text: field },
]

/**
 * The last stretch goes with the field, and those before it stand over it. Words about no passage
 * can only come first: elsewhere they go on from those before them.
 */
function writtenOf(stretches: readonly Stretch[]): Written {
  const all: Stretch[] = []
  for (const it of stretches) {
    const previous = all.at(-1)
    if (it.about !== null) all.push(it)
    else if (it.text.trim() === '') continue
    else if (previous === undefined) all.push(it)
    else all[all.length - 1] = { ...previous, text: joined(previous.text, it.text) }
  }
  const last = all.at(-1) ?? { about: null, text: '' }
  return { comments: { before: all.slice(0, -1), about: last.about }, field: last.text }
}

const isAbout = (a: PassageRef | null, b: PassageRef | null) =>
  b === null ? a === null : isSame(a, b)

/** Where the stretches of `sent` begin in those of `now`; -1 when they are not there. */
function placeOf(sent: readonly Stretch[], now: readonly Stretch[]): number {
  // Words that came meanwhile may stand before the first passage.
  return [0, 1].findIndex((from) =>
    sent.every(({ about }, i) => {
      const there = now[from + i]
      return there !== undefined && isAbout(there.about, about)
    }),
  )
}

/** What `now` says besides `was`, about its passage only when its words were changed. */
function besides(was: Stretch, now: Stretch): Stretch {
  const words = was.text.trim()
  if (now.text.trim() === '' || now.text.trim() === words) return { about: null, text: '' }
  return now.text.startsWith(`${words}\n\n`)
    ? { about: null, text: now.text.slice(words.length + 2) }
    : now
}

/** What is left once `sent` went, `now` being what is there after it: what came meanwhile stays. */
export function afterSending(sent: Written, now: Written): Written {
  const [mine, all] = [stretchesIn(sent), stretchesIn(now)]
  const from = placeOf(mine, all)
  if (from === -1) return now
  return writtenOf(
    all.map((it, i) => {
      const was = mine[i - from]
      return was === undefined ? it : besides(was, it)
    }),
  )
}

/** Puts what could not be sent back before what was written since, unless it is still there. */
export function putBack(sent: Written, now: Written): Written {
  const [mine, all] = [stretchesIn(sent), stretchesIn(now)]
  const from = placeOf(mine, all)
  const last = mine.at(-1)!
  const there = from === -1 ? undefined : all[from + mine.length - 1]
  if (there !== undefined && there.text.trim() !== '' && besides(last, there) !== there) return now
  return writtenOf([...mine, ...all])
}

/**
 * Words that come from elsewhere, such as from a story that is gone: after what is there, or, when
 * the message comments on passages, before those, since they are about none of them.
 */
export function withWords(now: Written, words: string): Written {
  const [first, ...rest] = stretchesIn(now)
  if (first!.about !== null) return writtenOf([{ about: null, text: words }, first!, ...rest])
  const text = first!.text === '' ? words : `${first!.text}\n\n${words}`
  return writtenOf([{ about: null, text }, ...rest])
}

/** Whether `now` holds only what is on its way already. */
export const isOnItsWay = (sent: Written, now: Written): boolean => {
  const [mine, all] = [stretchesIn(sent), stretchesIn(now)]
  return (
    mine.length === all.length &&
    mine.every(
      ({ about, text }, i) => isAbout(all[i]!.about, about) && all[i]!.text.trim() === text.trim(),
    )
  )
}

type Listener = (ref: PassageRef) => void
const composers = new Map<string, Listener>()

/** The composer of the room `room` takes the passages commented on in it. */
export function takesComments(room: string, take: Listener): () => void {
  composers.set(room, take)
  return () => void (composers.get(room) === take && composers.delete(room))
}

/** Puts a passage in the message of the room; `false` when nobody can write there now. */
export function commentOn(room: string, ref: PassageRef): boolean {
  const take = composers.get(room)
  take?.(ref)
  return take !== undefined
}
