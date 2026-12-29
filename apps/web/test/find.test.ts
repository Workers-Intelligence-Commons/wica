// Finding words in a room's conversation: matches whatever their case and accents, pointing back
// into the text as it is written, and the keys and steps of the find bar.

import { describe, expect, test } from 'bun:test'
import { findAll, fold } from '@workers-intelligence-commons/wica-client/said'
import { countWords, findKey, startMatch, stepMatch } from '../src/rooms/find.ts'

const words = (text: string, query: string) =>
  findAll(text, query).map((m) => text.slice(m.start, m.end))

describe('finding words', () => {
  test('finds every match, whatever its case', () => {
    expect(words('The receipt, the Receipt and the RECEIPT.', 'receipt')).toEqual([
      'receipt',
      'Receipt',
      'RECEIPT',
    ])
  })

  test('finds a word whatever its accents, as a dictated word often loses them', () => {
    expect(words('Mon résumé et mon CV', 'resume')).toEqual(['résumé'])
    expect(words('a resume', 'résumé')).toEqual(['resume'])
  })

  test('points into the text as written, even when its accents are separate characters', () => {
    // "é" written as "e" and a combining accent: two characters, one letter.
    const text = 'café au lait, café'
    expect(words(text, 'café')).toEqual(['café', 'café'])
    expect(findAll(text, 'au')).toEqual([{ start: 6, end: 8 }])
  })

  test('keeps the offsets of a character whose lower case is longer', () => {
    const { folded, from } = fold('İx')
    expect(folded).toBe('ix')
    expect(from).toEqual([0, 1])
    expect(words('Kİx', 'ix')).toEqual(['İx'])
  })

  test('finds nothing for an empty query, and trims the spaces around it', () => {
    expect(findAll('some text', '   ')).toEqual([])
    expect(words('a shed', ' shed ')).toEqual(['shed'])
  })

  test('finds matches one after the other, never overlapping', () => {
    expect(findAll('aaaa', 'aa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ])
  })
})

describe('moving between matches', () => {
  test('goes to the next match and back, round at either end', () => {
    expect(stepMatch(0, 3, false)).toBe(1)
    expect(stepMatch(2, 3, false)).toBe(0)
    expect(stepMatch(0, 3, true)).toBe(2)
    expect(stepMatch(-1, 3, false)).toBe(0)
    expect(stepMatch(-1, 3, true)).toBe(2)
    expect(stepMatch(0, 0, false)).toBe(-1)
  })

  test('starts on the first match the person sees or below, else on the last one', () => {
    expect(startMatch([10, 300, 900], 200)).toBe(1)
    expect(startMatch([10, 30], 200)).toBe(1)
    expect(startMatch([], 0)).toBe(-1)
  })

  test('says where it is among the matches', () => {
    expect(countWords(0, 3, 'shed')).toBe('1 of 3')
    expect(countWords(-1, 0, 'shed')).toBe('No match')
    expect(countWords(-1, 0, ' ')).toBe('')
  })
})

describe('the keys of the search', () => {
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const key = (
    k: string,
    mods: Partial<Record<'ctrl' | 'meta' | 'shift' | 'alt', boolean>> = {},
  ) => ({
    key: k,
    ctrlKey: mods.ctrl === true,
    metaKey: mods.meta === true,
    shiftKey: mods.shift === true,
    altKey: mods.alt === true,
  })

  test('Ctrl+F or ⌘F opens it from anywhere in the room', () => {
    expect(findKey(key('f', { ctrl: true }), false)).toBe('open')
    expect(findKey(key('F', { meta: true, shift: true }), false)).toBe('open')
    expect(findKey(key('f'), false)).toBeNull()
    expect(findKey(key('f', { ctrl: true, alt: true }), false)).toBeNull()
  })

  test('in its field, Enter and Ctrl+G go on, with Shift back, and Escape closes', () => {
    expect(findKey(key('Enter'), true)).toBe('next')
    expect(findKey(key('Enter', { shift: true }), true)).toBe('previous')
    expect(findKey(key('g', { ctrl: true }), true)).toBe('next')
    expect(findKey(key('G', { meta: true, shift: true }), true)).toBe('previous')
    expect(findKey(key('Escape'), true)).toBe('close')
    expect(findKey(key('a'), true)).toBeNull()
  })

  test('outside its field, Enter and Escape are not its own', () => {
    expect(findKey(key('Enter'), false)).toBeNull()
    expect(findKey(key('Escape'), false)).toBeNull()
  })
})
