// The note of the calls that ran before a rewrite, read back as calls (ADR 0033).

import { describe, expect, test } from 'bun:test'
import { ranCallsOf } from '../src/conversation/ran.ts'

const head = 'Before the person changed this conversation, these tool calls ran there:'

describe('the calls a rewrite note lists', () => {
  test('are read with their tool, their arguments and how they ended', () => {
    const note = [
      head,
      '- notion__search {"query":"receipts"} returned: [{"page":"Glass"}]',
      '- send_mail {"to":"a@b.c"} failed: no server',
      '- run_job {} still running in the background',
    ].join('\n')
    expect(ranCallsOf(note)).toEqual([
      { tool: 'notion__search', input: { query: 'receipts' }, state: 'done' },
      { tool: 'send_mail', input: { to: 'a@b.c' }, state: 'error' },
      { tool: 'run_job', input: {}, state: 'elsewhere' },
    ])
  })

  test('keep their tool when the note kept only a part of the arguments', () => {
    const cut = `- notion__search {"query":"${'x'.repeat(190)}… returned: nothing`
    expect(ranCallsOf([head, cut].join('\n'))).toEqual([
      { tool: 'notion__search', input: undefined, state: 'done' },
    ])
  })

  test('are none when the note lists none', () => {
    expect(ranCallsOf(head)).toEqual([])
  })
})
