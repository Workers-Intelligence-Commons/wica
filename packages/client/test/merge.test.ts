// Two people change one text at once (ADR 0073): no word either of them wrote is lost.

import { describe, expect, test } from 'bun:test'
import { changesBetween, mergeTexts, placeAfter } from '../src/text/merge.ts'

/** A source of numbers that a seed repeats. */
function random(seed: number) {
  let state = seed
  const next = () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0
    return state / 4_294_967_296
  }
  return { below: (n: number) => Math.floor(next() * n), next }
}

const COMMON = ['le', 'la', 'de', 'et', 'un', 'pour', 'jardin', 'pain', '-', '**fort**', '#']
const wordsIn = (text: string): readonly string[] => text.match(/[\p{L}\p{N}_]+/gu) ?? []

/** A text of short lines whose words come back often, as in real ones. */
const textOf = (r: ReturnType<typeof random>) =>
  Array.from({ length: r.below(8) }, () =>
    Array.from({ length: r.below(7) }, () => COMMON[r.below(COMMON.length)]).join(' '),
  ).join('\n')

/** Changes `text` some times: writes words of its own, removes some, breaks and joins lines. */
function changed(text: string, r: ReturnType<typeof random>, name: string) {
  let now = text
  const wrote: string[] = []
  for (let n = r.below(5); n > 0; n--) {
    const spaces = [...now.matchAll(/[ \n]|$/gu)].map((m) => m.index)
    const at = spaces[r.below(spaces.length)] ?? 0
    switch (r.below(4)) {
      case 0:
      case 1: {
        const word = `${name}${wrote.length}`
        wrote.push(word)
        now = `${now.slice(0, at)}${r.below(4) === 0 ? '\n' : ' '}${word}${now.slice(at)}`
        break
      }
      case 2: {
        const to = spaces.find((place) => place > at) ?? now.length
        now = now.slice(0, at) + now.slice(to)
        break
      }
      default:
        now = `${now.slice(0, at)}\n${now.slice(at)}`
    }
  }
  return { text: now, wrote: wrote.filter((word) => wordsIn(now).includes(word)) }
}

describe('mergeTexts', () => {
  test('makes the changes of both when they changed different words of one paragraph', () => {
    expect(
      mergeTexts(
        'Semer les tomates en mars, puis arroser.',
        'Semer les tomates en avril, puis arroser.',
        'Semer les tomates en mars, puis arroser chaque soir.',
      ),
    ).toEqual({
      text: 'Semer les tomates en avril, puis arroser chaque soir.',
      twice: false,
      clash: false,
    })
  })

  test('keeps what one rewrote when the other removed it', () => {
    expect(mergeTexts('un\ndeux\ntrois', 'un\ntrois', 'un\ndeux et demi\ntrois').text).toBe(
      'un\ndeux et demi\ntrois',
    )
  })

  test('keeps paragraphs written at one place apart, whatever blank lines were there', () => {
    expect(mergeTexts('un\n\n', 'un\n\nA moi.', 'un\n\nA toi.').text).toBe('un\n\nA moi.\n\nA toi.')
    expect(mergeTexts('un\n\ndeux', 'un\n\nA moi.\n\ndeux', 'un\n\nA toi.\n\ndeux').text).toBe(
      'un\n\nA moi.\n\nA toi.\n\ndeux',
    )
  })

  test('repeats only the paragraph both changed when one rewrote the whole letter', () => {
    const was =
      'Bonjour à tous,\n\nLa fête a lieu samedi dans la cour.\n\nChacun apporte un plat.\n\nLéa'
    const mine = was.replace('samedi', 'dimanche')
    const theirs =
      'Chers voisins,\n\nNous ferons la fête vendredi soir au jardin.\n\nVenez avec une salade.\n\nLéa Martin'
    const { text, twice } = mergeTexts(was, mine, theirs)
    expect(twice).toBe(true)
    expect(text.split('\n\n').toSorted()).toEqual(
      [...theirs.split('\n\n'), 'La fête a lieu dimanche dans la cour.'].toSorted(),
    )
    expect(mergeTexts(was, theirs, mine).text.split('\n\n').length).toBe(5)
  })

  test('puts the two versions of a paragraph in two paragraphs, and those of an item in two items', () => {
    expect(
      mergeTexts(
        'A.\n\nOn part lundi.\n\nB.',
        'A.\n\nOn part mardi.\n\nB.',
        'A.\n\nOn part jeudi.\n\nB.',
      ),
    ).toEqual({
      text: 'A.\n\nOn part mardi.\n\nOn part jeudi.\n\nB.',
      twice: true,
      clash: true,
    })
    expect(
      mergeTexts('- un\n- deux\n- trois', '- un\n- douze\n- trois', '- un\n- vingt\n- trois').text,
    ).toBe('- un\n- douze\n- vingt\n- trois')
  })

  test('says that two versions of a paragraph follow each other when both wrote it at one place', () => {
    const mine = 'Un.\n\nChacun apporte un plat pour la table.\n\nFin.'
    const theirs = 'Un.\n\nChacun apporte un plat et une chaise pour la table.\n\nFin.'
    expect(mergeTexts('Un.\n\nFin.', mine, theirs).twice).toBe(true)
    expect(mergeTexts('Un.\n\nFin.', mine, 'Un.\n\nVenez tous samedi.\n\nFin.').twice).toBe(false)
  })

  test('follows a paragraph that one splits or joins while the other writes in it', () => {
    expect(mergeTexts('Un. Deux.', 'Un.\n\nDeux.', 'Un. Deux. Trois.').text).toBe(
      'Un.\n\nDeux. Trois.',
    )
    expect(mergeTexts('Un.\n\nDeux.', 'Un. Deux.', 'Un.\n\nDeux. Trois.').text).toBe(
      'Un. Deux. Trois.',
    )
    expect(mergeTexts('Un.\n\nDeux.', 'Un. Deux.', 'Un.\n\nAutre.\n\nDeux.').text).toBe(
      'Un.\n\nAutre.\n\nDeux.',
    )
  })

  test('puts the lines both wrote at one place one after the other', () => {
    expect(mergeTexts('un', 'un\ndeux', 'un\ntrois')).toEqual({
      text: 'un\ndeux\ntrois',
      twice: false,
      clash: false,
    })
  })

  test('never takes an empty line for the place where a line both rewrote stands', () => {
    const merged = mergeTexts('a b\n\nc d\n\ne', 'a 1 b\n\nc 2 d\n 3\ne', 'a b 4\n 5\nc d 6\n\ne')
    const twice = merged.text.split('c').length > 2
    expect(twice).toBe(merged.twice)
    for (const word of '123456') expect(merged.text).toContain(word)
  })

  test('keeps the words of both, whatever each one did', () => {
    for (let seed = 1; seed <= 20_000; seed++) {
      const r = random(seed)
      const was = textOf(r)
      const mine = changed(was, r, 'moi')
      const theirs = changed(was, r, 'toi')
      const { text } = mergeTexts(was, mine.text, theirs.text)
      const kept = wordsIn(text)
      const missing = [...mine.wrote, ...theirs.wrote].filter((word) => !kept.includes(word))
      if (missing.length > 0) throw new Error(JSON.stringify({ seed, was, mine, theirs, text }))
      expect(mergeTexts(was, mine.text, was).text).toBe(mine.text)
      expect(mergeTexts(was, was, theirs.text).text).toBe(theirs.text)
      expect(mergeTexts(was, mine.text, mine.text).text).toBe(mine.text)
    }
  })

  test('stays quick on a long text rewritten whole', () => {
    const r = random(7)
    const long = (name: string) =>
      Array.from({ length: 4000 }, (_, i) => `${name}${r.below(900)} ligne ${i}`).join('\n')
    const began = performance.now()
    mergeTexts(long('a'), long('b'), long('c'))
    expect(performance.now() - began).toBeLessThan(2000)
  })
})

describe('changesBetween', () => {
  test('gives back both texts', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const r = random(seed)
      const before = textOf(r)
      const after = changed(before, r, 'moi').text
      const pieces = changesBetween(before, after)
      const side = (left: string) =>
        pieces
          .filter(({ kind }) => kind !== left)
          .map(({ text }) => text)
          .join('')
      expect(side('added')).toBe(before)
      expect(side('removed')).toBe(after)
    }
  })
})

describe('placeAfter', () => {
  test('keeps the cursor after the letter it followed', () => {
    const before = 'Bonjour le monde'
    expect(placeAfter(before, `Titre\n${before}`, 7)).toBe(13)
    expect(placeAfter(before, `${before} entier`, before.length)).toBe(before.length)
    expect(placeAfter(before, 'Bonjour monde', 9)).toBe(8)
  })
})
