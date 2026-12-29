// What a search reads of a message, and what it shows of it (ADR 0099).

import { describe, expect, test } from 'bun:test'
import type { Item } from '../src/index.ts'
import { around, saidBy, wordsOf } from '../src/text/said.ts'

const at = '2026-12-19T10:00:00.000Z'
const parts = (text: string) => [{ type: 'text' as const, text }]

describe('what a message says', () => {
  test('is what the person reads, without the marks nor what is for the model', () => {
    const reply: Item = {
      id: 'a',
      at,
      kind: 'text',
      text: '**The** [shed](https://x.y/z)\n\n- dry',
    }
    expect(saidBy(reply)).toBe('The shed dry')
    const task =
      'Task from conversation "c1", which created you:\n\nSort the boxes.\n\nWhen you are done, report your result. Reply with the answer tool, giving conversation "c1" and question "q1".'
    expect(
      saidBy({
        id: 'b',
        at,
        kind: 'agent_message',
        agent: 'c1',
        trust: 'known',
        parts: parts(task),
      }),
    ).toBe('Sort the boxes.')
  })

  test('is nothing for a thought or a call, whose words the search never gives', () => {
    expect(saidBy({ id: 'a', at, kind: 'reasoning', text: 'pelican' } as Item)).toBeNull()
    expect(
      saidBy({
        id: 'b',
        at,
        kind: 'tool_call',
        callId: 'c',
        tool: 'save',
        input: { secret: 'pelican' },
        mode: 'awaited',
      } as Item),
    ).toBeNull()
  })
})

describe('what shows of a message found', () => {
  const long = `${'before '.repeat(40)}the Résumé is here ${'after '.repeat(60)}`

  test('holds the words, cut between two others', () => {
    const shown = around(long, wordsOf('resume'))
    expect(shown).toContain('the Résumé is here')
    expect(shown.length).toBeLessThan(200)
    expect(shown).toMatch(/^…before .* after…$/u)
  })

  test('is the whole of a short message', () => {
    expect(around('Tea at noon', ['noon'])).toBe('Tea at noon')
  })
})
