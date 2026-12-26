// The message being written about passages of a text (ADR 0073).

import { describe, expect, test } from 'bun:test'
import { type PassageRef, stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import {
  afterSending,
  commentedOn,
  messageWith,
  NO_COMMENTS,
  withoutPassage,
  withText,
} from '../src/composer/comments.ts'

const ref = (words: string): PassageRef => ({
  thing: 't',
  name: 'Letter',
  version: 1,
  start: 0,
  end: words.length,
  nth: 1,
  of: 1,
  paragraph: 1,
  words,
})
const [one, two] = [ref('One.'), ref('Two.')]

describe('the passages a message comments on', () => {
  test('each keep their comment beside them, after the words begun', () => {
    const first = commentedOn({ comments: NO_COMMENTS, field: 'Hello' }, one)
    expect(first.field).toBe('')
    const second = commentedOn({ ...first, field: 'Shorter' }, two)
    // The same button pressed twice adds nothing.
    expect(commentedOn(second, two)).toEqual(second)
    expect(stretchesOf(messageWith({ ...second, field: 'Longer' }))).toEqual([
      { about: null, text: 'Hello' },
      { about: one, text: 'Shorter' },
      { about: two, text: 'Longer' },
    ])
    expect(withText(second.comments, 1, 'Warmer').before[1]!.text).toBe('Warmer')
  })

  test('leave their words when they are removed', () => {
    const first = commentedOn({ comments: NO_COMMENTS, field: '' }, one)
    expect(withoutPassage({ ...first, field: 'Shorter' }, 0)).toEqual({
      comments: NO_COMMENTS,
      field: 'Shorter',
    })
    const second = { ...commentedOn({ ...first, field: 'Shorter' }, two), field: 'Longer' }
    expect(withoutPassage(second, 1)).toEqual({
      comments: { before: [], about: one },
      field: 'Shorter\n\nLonger',
    })
    expect(withoutPassage(second, 0)).toEqual({
      comments: { before: [{ about: null, text: 'Shorter' }], about: two },
      field: 'Longer',
    })
  })

  test('go when they are sent, and those added meanwhile stay', () => {
    const { comments } = commentedOn({ comments: NO_COMMENTS, field: 'Hello' }, one)
    expect(afterSending(comments, comments)).toEqual(NO_COMMENTS)
    const during = commentedOn({ comments, field: 'Shorter' }, two)
    expect(afterSending(comments, during.comments)).toEqual({ before: [], about: two })
  })
})
