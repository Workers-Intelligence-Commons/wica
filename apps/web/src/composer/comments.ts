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

/** What is left once `sent` went, `now` being what is there after it: what came meanwhile stays. */
export function afterSending(sent: Comments, now: Comments): Comments {
  const same = now.about === sent.about
  // A passage commented meanwhile moved the words that were being sent before it.
  return {
    before: now.before.slice(sent.before.length + (same ? 0 : 1)),
    about: same ? null : now.about,
  }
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
