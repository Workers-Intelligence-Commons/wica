// Forgetting a passage of a note (ADR 0111), on notes made at random: only whole lines of that passage
// leave, what is left is read as it was, and putting it back gives the very same text.

import { expect, test } from 'bun:test'
import {
  changeFrom,
  correct,
  followed,
  forget,
  type NoteState,
  partsOf,
  putBack,
  wordsOf,
} from '../src/text/notes.ts'

/** Numbers that are the same at each run, from 0 to 1. */
function chance(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** A note with every kind of passage, each line of which says something no other line says. */
function noteOf(random: () => number): string {
  let words = 0
  const below = (most: number) => Math.floor(random() * most)
  const one = <A>(of: readonly A[]) => of[below(of.length)]!
  const say = () => `${one(['tea', 'Élise', 'the 🌹 garden', 'milk', 'Monday'])} ${++words}`
  const many = (most: number, make: () => string) =>
    Array.from({ length: 1 + below(most) }, make).join('\n')
  const items = (indent: string, depth: number): string =>
    many(3, () => {
      const mark = one(['- ', '* ', '1. '])
      const under = indent + ' '.repeat(mark.length)
      const more = random()
      return (
        `${indent}${mark}${say()}` +
        (more < 0.2 ? `\n${under}goes on with ${say()}` : '') +
        (more > 0.5 && depth < 2 ? `\n${items(under, depth + 1)}` : '') +
        (more > 0.4 && more < 0.5 ? `\n\n${under}Another paragraph, ${say()}.` : '')
      )
    })
  const blocks = [
    () => `${'#'.repeat(1 + below(3))} ${say()}`,
    () => `She drinks ${say()}\nand likes ${say()}.`,
    () => many(3, () => `Likes ${say()}.`),
    () => many(3, () => `Name: ${say()}`),
    () => items('', 0),
    () => `| a ${say()} | b |\n| --- | --- |\n${many(3, () => `| ${say()} | x |`)}`,
    () => `\`\`\`\ncode ${say()}\n\n- not an item ${say()}\n\`\`\``,
    () => `> quoted ${say()}\n> and ${say()}`,
  ]
  const start = random() < 0.2 ? `---\ntopic: ${say()}\n---\n` : ''
  let text = start + '\n'.repeat(below(2))
  const count = 1 + below(6)
  for (let n = 0; n < count; n++)
    text += (n === 0 ? '' : one(['\n\n', '\n\n', '\n\n\n'])) + one(blocks)()
  return text + '\n'.repeat(below(3))
}

const RUNS = 400
const withWords = (lines: readonly string[]) => lines.filter((line) => line.trim() !== '')
const read = (text: string) => partsOf(text).map((part) => wordsOf(text, part))

test('only the lines of the passage leave, and putting it back gives the same text', () => {
  for (let seed = 1; seed <= RUNS; seed++) {
    const text = noteOf(chance(seed))
    const lines = text.split('\n')
    for (const part of partsOf(text)) {
      const state = forget({ text, forgotten: [] }, part, 'a')
      const at = `note ${seed}, line ${part.from}`
      expect([at, withWords(state.text.split('\n'))]).toEqual([
        at,
        withWords([...lines.slice(0, part.from), ...lines.slice(part.end)]),
      ])
      expect([at, putBack(state, 'a').text]).toEqual([at, text])
    }
  }
})

test('the passages around a forgotten one are read as they were', () => {
  for (let seed = 1; seed <= RUNS; seed++) {
    const text = noteOf(chance(seed))
    const parts = partsOf(text)
    for (const [n, part] of parts.entries()) {
      const left = [...parts.slice(0, n), ...parts.slice(n + 1 + part.under)]
      const { text: after } = forget({ text, forgotten: [] }, part, 'a')
      expect([seed, part.from, read(after)]).toEqual([
        seed,
        part.from,
        left.map((it) => wordsOf(text, it)),
      ])
    }
  }
})

/** A note with several passages forgotten, one after the other, some inside others. */
function forgetting(seed: number) {
  const random = chance(seed)
  const text = noteOf(random)
  let state: NoteState = { text, forgotten: [] }
  for (let n = 0; n < 4; n++) {
    const parts = partsOf(state.text)
    if (parts.length > 0)
      state = forget(state, parts[Math.floor(random() * parts.length)]!, String(n))
  }
  return { random, text, state }
}

test('several passages put back, the last forgotten first, give the same text', () => {
  for (let seed = 1; seed <= RUNS; seed++) {
    const { text, state } = forgetting(seed)
    let back = state
    for (const id of ['3', '2', '1', '0']) back = putBack(back, id)
    expect([seed, back]).toEqual([seed, { text, forgotten: [] }])
  }
})

test('several passages put back in any order give the same text', () => {
  for (let seed = 1; seed <= RUNS; seed++) {
    const { random, text, state } = forgetting(seed)
    let back = state
    while (back.forgotten.length > 0) {
      const shown = back.forgotten.filter(({ inside }) => inside === null)
      back = putBack(back, shown[Math.floor(random() * shown.length)]!.id)
    }
    expect([seed, back.text]).toEqual([seed, text])
  }
})

test('a passage put back once another was corrected keeps the correction', () => {
  const text = 'Likes tea.\n\nHas a dog.\n\nLives in Lyon.'
  const state = forget({ text, forgotten: [] }, partsOf(text)[1]!, 'dog')
  const corrected = correct(state, partsOf(state.text)[1]!, 'Lives in Nice.')!
  expect(putBack(corrected, 'dog').text).toBe('Likes tea.\n\nHas a dog.\n\nLives in Nice.')
})

test('what is sent to Wica is one passage, which makes the note what the page shows', () => {
  for (let seed = 1; seed <= RUNS; seed++) {
    const text = noteOf(chance(seed))
    for (const part of partsOf(text)) {
      const after = forget({ text, forgotten: [] }, part, 'a').text
      const { at, old, new: put } = changeFrom(text, after)
      expect(text.slice(at, at + old.length)).toBe(old)
      expect(text.slice(0, at) + put + text.slice(at + old.length)).toBe(after)
      // No half of a character is sent alone.
      expect([old, put].some((it) => /\p{Surrogate}/u.test(it))).toBe(false)
    }
  }
})

test('a passage finds its place in a note someone else changed, and only where it is sure', () => {
  const text = 'Likes tea.\n\nHas a dog.\n\nLives in Lyon.'
  const state = forget({ text, forgotten: [] }, partsOf(text)[1]!, 'dog')
  const longer = followed(state, `# Ada\n\n${state.text}\n\nWorks at night.`)
  expect(putBack(longer, 'dog').text).toBe(
    '# Ada\n\nLikes tea.\n\nHas a dog.\n\nLives in Lyon.\n\nWorks at night.',
  )
  // The lines that were around it no longer touch, or do in two places.
  const between = 'Likes tea.\n\nHas a cat.\n\nLives in Lyon.'
  expect(followed(state, between).forgotten).toEqual([])
  expect(followed(state, `${state.text}\n\n${state.text}`).forgotten).toEqual([])
})
