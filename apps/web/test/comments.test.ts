// The message being written about passages of a text (ADR 0073).

import { describe, expect, test } from 'bun:test'
import { type PassageRef, stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import {
  afterSending,
  commentedOn,
  messageWith,
  NO_COMMENTS,
  putBack,
  withoutPassage,
  withText,
  withWords,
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

  const sent = commentedOn({ comments: NO_COMMENTS, field: 'Hello' }, one)
  const whole = { ...sent, field: 'Shorter' }
  const nothing = { comments: NO_COMMENTS, field: '' }

  test('go when they are sent, and what was added meanwhile stays', () => {
    expect(afterSending(whole, whole)).toEqual(nothing)
    // As the browser gives them back, which are other objects.
    expect(afterSending(whole, structuredClone(whole))).toEqual(nothing)
    expect(afterSending(whole, commentedOn(whole, two))).toEqual({
      comments: { before: [], about: two },
      field: '',
    })
    expect(afterSending(whole, { ...whole, field: 'Shorter\n\nAnd warm' }).field).toBe('And warm')
    // The field that replaced the one they left never held them.
    const other = commentedOn(nothing, two)
    expect(afterSending(whole, other)).toEqual(other)
  })

  test('come back before what was written since, when they could not be sent', () => {
    expect(putBack(whole, whole)).toEqual(whole)
    expect(putBack(whole, nothing)).toEqual(whole)
    expect(putBack(whole, { comments: NO_COMMENTS, field: 'And warm' })).toEqual({
      ...whole,
      field: 'Shorter\n\nAnd warm',
    })
    expect(putBack(whole, { ...commentedOn(nothing, two), field: 'Longer' })).toEqual({
      comments: { before: [...whole.comments.before, { about: one, text: 'Shorter' }], about: two },
      field: 'Longer',
    })
  })

  test('are never what the words of a story are about', () => {
    expect(withWords(whole, 'Bring the tree')).toEqual({
      comments: { before: [{ about: null, text: 'Hello\n\nBring the tree' }], about: one },
      field: 'Shorter',
    })
    const alone = { ...commentedOn(nothing, one), field: 'Shorter' }
    const both = withWords(alone, 'Bring the tree')
    expect(both.comments.before).toEqual([{ about: null, text: 'Bring the tree' }])
    // Those words stay when they came while the comment was on its way.
    const left = { comments: NO_COMMENTS, field: 'Bring the tree' }
    expect(afterSending(alone, both)).toEqual(left)
    expect(afterSending(whole, withWords(whole, 'Bring the tree'))).toEqual(left)
    expect(withWords({ comments: NO_COMMENTS, field: 'Before' }, 'After').field).toBe(
      'Before\n\nAfter',
    )
  })
})
