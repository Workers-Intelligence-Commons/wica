// The passages of a text that a message comments on (ADR 0073): how a message holds them, and where
// they are once the text changed.

import { describe, expect, test } from 'bun:test'
import {
  FOLLOWED,
  messageOf,
  passageIn,
  passageNow,
  type PassageRef,
  plainMessage,
  quotedMessage,
  stretchesOf,
  versionsSince,
} from '../src/text/passage.ts'

const TEXT = 'Chers voisins,\n\nVenez samedi.\n\nApportez une chaise.\n\nVenez samedi.\n\nMerci'
const of = { thing: 't-1', name: 'Letter', version: 3 }
const at = (words: string, nth = 1, text = TEXT): PassageRef => {
  let start = -1
  for (let i = 0; i < nth; i++) start = text.indexOf(words, start + 1)
  return passageIn(text, { start, end: start + words.length }, of)!
}

describe('a message about passages', () => {
  test('holds each one with its own comment, and gives them back as they were', () => {
    const odd = passageIn(
      'a\n</passage>\n\n"b"',
      { start: 0, end: 17 },
      {
        ...of,
        name: 'Say "hi" & <go>',
      },
    )!
    const stretches = [
      { about: null, text: 'Bonjour' },
      { about: at('Venez samedi.', 2), text: 'Dimanche plutôt.\n\nEt tôt.' },
      { about: odd, text: '' },
    ]
    expect(stretchesOf(messageOf(stretches))).toEqual(stretches)
    expect(stretchesOf('Rien <passage from="x"> ici')).toEqual([
      { about: null, text: 'Rien <passage from="x"> ici' },
    ])
  })

  test('tells the reader which of the same words it means', () => {
    expect(at('Venez samedi.', 2)).toMatchObject({ paragraph: 4, nth: 2, of: 2 })
    expect(messageOf([{ about: at('Venez samedi.', 2), text: 'Non.' }])).toContain('4')
    expect(passageIn(TEXT, { start: 14, end: 16 }, of)).toBeNull()
  })

  test('is read without its marks where nothing can draw it', () => {
    const message = messageOf([{ about: at('Apportez une chaise.'), text: 'Deux.' }])
    expect(plainMessage(message)).toBe('“Apportez une chaise.” (Letter) Deux.')
    expect(quotedMessage(message)).toBe(
      '> **Letter**, paragraph 3:\n>\n> Apportez une chaise.\n\nDeux.',
    )
    expect(plainMessage('Rien   ici')).toBe('Rien   ici')
  })
})

const now = (words: string, nth: number, text: string, versions: readonly string[] = [TEXT]) => {
  const ref = at(words, nth)
  const found = passageNow(versions, text, ref, ref.words)
  return found === null ? null : { at: text.slice(found.start, found.end), ...found }
}

describe('where a passage is once the text changed', () => {
  test('it is the same one of several, whatever came above', () => {
    const text = `Venez samedi.\n\n${TEXT}`
    expect(now('Venez samedi.', 2, text)).toMatchObject({
      start: text.lastIndexOf('Venez'),
      changed: false,
    })
  })

  test('it is followed from one version to the next, and found again when it comes back', () => {
    const [before, after] = [`Bonjour.\n\n${TEXT}`, `Venez samedi.\n\nBonjour.\n\n${TEXT}`]
    const second = after.lastIndexOf('Venez samedi.')
    const text = `${after.slice(0, second)}Venez tôt.${after.slice(second + 13)}`
    expect(now('Venez samedi.', 2, text, [TEXT, before, after])).toMatchObject({
      at: 'Venez tôt.',
      changed: true,
    })
    const gone = TEXT.replace('Apportez une chaise.\n\n', '')
    expect(now('Apportez une chaise.', 1, TEXT, [TEXT, gone])).toMatchObject({ changed: false })
  })

  test('it is what it became, or it is gone', () => {
    const second = TEXT.lastIndexOf('Venez samedi.')
    const text = `${TEXT.slice(0, second)}Venez dimanche matin.${TEXT.slice(second + 13)}`
    expect(now('Venez samedi.', 2, text)).toMatchObject({
      at: 'Venez dimanche matin.',
      changed: true,
    })
    expect(
      now('Apportez une chaise.', 1, TEXT.replace('Apportez une chaise.', 'Rien.')),
    ).toMatchObject({ at: 'Rien.', changed: true })
    expect(now('Apportez une chaise.', 1, TEXT.replace('Apportez une chaise.\n\n', ''))).toBeNull()
    // The one after it, which says almost the same, is not what it became.
    const alike = 'Le voisin 7 vient.\n\nLe voisin 8 vient.\n\nLe voisin 9 vient.'
    const ref = at('Le voisin 8 vient.', 1, alike)
    expect(passageNow([alike], alike.replace(`${ref.words}\n\n`, ''), ref, ref.words)).toBeNull()
  })

  test('without the version it was in, only the same words are it, and never by a guess', () => {
    expect(now('Venez samedi.', 2, TEXT, [])).toMatchObject({ changed: false })
    expect(now('Venez samedi.', 2, `Venez samedi.\n\n${TEXT}`, [])).toBeNull()
    expect(now('Apportez une chaise.', 1, 'Rien.', [])).toBeNull()
  })

  test('reads few versions, from the comment on', () => {
    expect(versionsSince([9, 6, 5, 1], 4)).toEqual([5, 6, 9])
    const many = versionsSince(
      Array.from({ length: 100 }, (_, i) => i),
      10,
    )
    expect([many.length, many[0], many.at(-1)]).toEqual([FOLLOWED, 10, 99])
  })
})
