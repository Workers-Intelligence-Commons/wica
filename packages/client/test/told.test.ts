// Whether a call still waits for the person, which decides whether its notification still shows.
// What an agent chose to say is tested with the stories it makes (apps/web/test/stories.test.ts).

import { expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/harness'
import { waitsForPerson } from '../src/api/told.ts'

const at = '2026-12-05T10:00:00.000Z'
const journal = (...bodies: object[]) =>
  bodies.map((body, i) => ({ id: `i${i}`, at, callId: 'c', ...body })) as unknown as Item[]
const output = [{ type: 'text', text: 'Monday' }]

test('a call waits for the person until they answer it, whatever it asks of them', () => {
  const question = { kind: 'tool_call', tool: 'ask_user', input: {}, mode: 'awaited' }
  const work = { ...question, tool: 'delete_file' }
  const allowed = { kind: 'permission', answer: 'allow', decidedBy: 'rules' }
  const pending = { kind: 'permission', answer: 'pending' }
  const asked = { kind: 'tool_question', question: { wait: { for: 'agreement' } } }
  const waits: Record<string, Item[]> = {
    question: journal(question, allowed),
    leave: journal(work, pending),
    'question of a tool': journal(work, allowed, asked),
  }
  const over: Record<string, Item[]> = {
    'a call that runs': journal(work, allowed),
    'an answered question': journal(question, allowed, { kind: 'tool_outcome', output }),
    'a leave given': journal(work, pending, { ...allowed, decidedBy: 'person' }),
    'a leave refused': journal(work, pending, { ...allowed, answer: 'deny' }),
    'a question of a tool answered': journal(work, allowed, asked, { kind: 'tool_answer' }),
    'another call': journal({ ...question, callId: 'd' }),
  }
  expect(Object.entries(waits).filter(([, items]) => !waitsForPerson(items, 'c'))).toEqual([])
  expect(Object.entries(over).filter(([, items]) => waitsForPerson(items, 'c'))).toEqual([])
})
