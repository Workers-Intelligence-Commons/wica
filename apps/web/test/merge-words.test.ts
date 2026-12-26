// The words begun in a field open in two tabs, each changed on its side: neither change is lost,
// and the cursor stays where the person was.

import { describe, expect, test } from 'bun:test'
import { mergeWords } from '../src/conversation/merge-words.ts'

/** The merged text, with `|` where the cursor of this tab is; `mine` holds the same sign. */
const merged = (base: string, mine: string, theirs: string) => {
  const cursor = mine.indexOf('|')
  const { text, placeOf } = mergeWords(base, mine.replace('|', ''), theirs)
  const at = placeOf(cursor)
  return `${text.slice(0, at)}|${text.slice(at)}`
}

describe('two tabs', () => {
  const cases: readonly (readonly [string, string, string, string, string])[] = [
    ['nothing changed here', 'Hello', 'Hel|lo', 'Hello you', 'Hel|lo you'],
    ['nothing changed there', 'Hello', 'Hello you|', 'Hello', 'Hello you|'],
    [
      'the first letter typed as words come after',
      'Hello',
      'Hello!|',
      'Hello\n\nMore',
      'Hello!|\n\nMore',
    ],
    ['the first letter typed in an empty field', '', 'X|', 'More', 'X|\n\nMore'],
    [
      'words added before the cursor',
      'one two',
      'one two three|',
      'zero one two',
      'zero one two three|',
    ],
    ['words sent from there while typing goes on', 'Sent', 'Sent!|', '', '!|'],
    ['words cleared here as others come', 'Old', '|', 'Old\n\nMore', '|More'],
    [
      'the same word replaced by both',
      'a red hat',
      'a blue| hat',
      'a green hat',
      'a blue|\n\ngreen hat',
    ],
    ['a part of a removed sentence rewritten', 'keep one two', 'keep one six|', 'keep', 'keepsix|'],
    ['the same change in both', 'a', 'ab|', 'ab', 'ab|'],
  ]
  for (const [what, base, mine, theirs, both] of cases)
    test(what, () => expect(merged(base, mine, theirs)).toBe(both))
})
