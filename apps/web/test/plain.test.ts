// What a call sent or received, read by someone who has never seen code: no bracket, no quote and no
// field name as a program writes it, whole or cut anywhere, and nothing lost.

import { describe, expect, test } from 'bun:test'
import { plainReceived, plainSent, plainText } from '../src/conversation/plain.ts'

const CODE = /[{}[\]"]|\\n|_/u
const receipts = {
  results: [
    { title: 'Glass panes', date: '2026-01-04', total: '€96', paid: true },
    { title: 'Tomato seeds', date: '2026-03-02T09:30:00Z', total: '€4', paid: false },
  ],
  next_cursor: null,
}

describe('what a call received', () => {
  test('is a thing a line, in daily words, with the text as it came behind it', () => {
    const plain = plainReceived(JSON.stringify(receipts))
    expect(plainText(plain).split('\n')).toEqual([
      'Glass panes, date: 4 January 2026, total: €96, paid: yes',
      'Tomato seeds, date: 2 March 2026, 09:30 UTC, total: €4, paid: no',
    ])
    expect(plain.cut).toBe(false)
    expect(JSON.parse(plain.raw!)).toEqual(receipts)
  })

  test('names each field of a thing, and what holds others over them', () => {
    const plain = plainReceived(
      JSON.stringify({ user_name: 'ada', address: { city: 'Ghent', floors: [1, 2] }, notes: '' }),
    )
    expect(plain.lines).toEqual([
      { name: 'User name', value: 'ada', level: 0 },
      { name: 'Address', value: '', level: 0 },
      { name: 'City', value: 'Ghent', level: 1 },
      { name: 'Floors', value: '1, 2', level: 1 },
    ])
  })

  test('is read in what wraps it: JSON in a text, after words, or a line each', () => {
    const wrapped = JSON.stringify([{ type: 'text', text: JSON.stringify(receipts.results) }])
    for (const text of [
      wrapped,
      `Found 2:\n${JSON.stringify(receipts)}`,
      receipts.results.map((r) => JSON.stringify(r)).join('\n'),
    ]) {
      const shown = plainText(plainReceived(text))
      expect(shown).toContain('Glass panes, date: 4 January 2026')
      expect(shown).not.toMatch(CODE)
    }
  })

  test('is read as far as it goes, wherever it was cut, and says that the end is missing', () => {
    for (const text of [JSON.stringify(receipts), JSON.stringify(receipts, null, 2)])
      for (let end = 2; end < text.length; end++) {
        const plain = plainReceived(`${text.slice(0, end)}\n[40 characters cut]`)
        expect([end, plain.cut]).toEqual([end, true])
        expect([end, plainText(plain).match(CODE)?.[0]]).toEqual([end, undefined])
      }
    const half = JSON.stringify(receipts).slice(0, 60)
    expect(plainText(plainReceived(`${half}\n[40 characters cut]`))).toContain('Glass panes')
  })

  test('that is no JSON stays as it was written', () => {
    for (const text of [
      'See [1] and {braces}.\nDone.',
      '- [x] done\n- [ ] to do',
      'if (a) { b() }',
      '[1] Smith, 2020',
    ])
      expect(plainReceived(text)).toEqual({
        lines: [{ name: null, value: text, level: 0 }],
        cut: false,
        raw: null,
      })
  })
})

describe('what a call sent', () => {
  test('keeps every field, empty ones too, since the person may judge it', () => {
    const plain = plainSent({
      to: ['ada@a.example'],
      send_at: '2026-12-10',
      cc: null,
      urgent: true,
    })
    expect(plainText(plain)).toBe(
      'To: ada@a.example\nSend at: 10 December 2026\nCc: nothing\nUrgent: yes',
    )
  })

  test('is nothing when the call had nothing to send', () => {
    expect([plainSent(undefined).lines, plainSent({}).lines]).toEqual([[], []])
  })
})

test('a long answer takes no time worth noticing', () => {
  // The work the reading does, as the processor time of this process: the clock would also count
  // the time a busy computer gives to other programs.
  const from = process.cpuUsage()
  for (const piece of ['{', '[', '[{"a":', '{"a":1}\n', '[1] ', '"', '{"a" '])
    plainReceived(piece.repeat(50_000 / piece.length))
  const used = process.cpuUsage(from)
  expect((used.user + used.system) / 1000).toBeLessThan(2000)
})
