// A reply the person stopped stays in the conversation, from the journal alone (ADR 0060), so that
// every device and a reload show the same: the text and the thought, who stopped it, and a turn that
// is over.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { STOPPED_BY_META } from '@workers-intelligence-commons/wica-client/api'
import { stoppedWords } from '../src/conversation/step-words.ts'
import {
  endsDrawn,
  hasStoppedReply,
  turnsOf,
  workLine,
  timesOf,
} from '../src/conversation/turns.ts'
import { conversationView } from '../src/conversation/view.ts'

let n = 0
const at = '2026-12-05T10:00:00.000Z'
const item = (body: Record<string, unknown>): Item => ({ id: `i${++n}`, at, ...body }) as Item
const message = (text: string) => item({ kind: 'message', parts: [{ type: 'text', text }] })
const none = new Map<string, string>()
const name = (id: string) => (id === 'boss' ? 'Boss' : null)

const read = (items: readonly Item[]) => {
  const view = conversationView(items, none)
  const turns = turnsOf(view)
  return { view, turns, line: workLine(turns[0]!, view, timesOf(items, turns), name) }
}

describe('a stopped reply', () => {
  test('shows its text, who stopped it, and is no longer being written', () => {
    const { view, turns } = read([
      message('Tell me'),
      item({
        kind: 'text',
        text: 'Once upon',
        stopped: true,
        meta: { [STOPPED_BY_META]: { kind: 'person' } },
      }),
    ])
    expect(view.entries[1]).toMatchObject({
      type: 'assistant',
      text: 'Once upon',
      stopped: { kind: 'person' },
    })
    expect(view.working).toBe(false)
    expect(turns[0]!.answer.map((a) => a.text)).toEqual(['Once upon'])
    expect(hasStoppedReply(turns[0]!)).toBe(true)
  })

  test('keeps a thought that ended it, as a step, and the turn is over', () => {
    const { view, turns, line } = read([
      message('Tell me'),
      item({
        kind: 'reasoning',
        text: 'They want it by date.',
        stopped: true,
        meta: { [STOPPED_BY_META]: { kind: 'agent', agentId: 'boss' } },
      }),
    ])
    expect(view.working).toBe(false)
    expect(turns[0]!.steps[0]).toMatchObject({
      type: 'reasoning',
      text: 'They want it by date.',
      stopped: { kind: 'agent', agentId: 'boss' },
    })
    // Said as a stop, by whom, never as a failure.
    expect(line.title).toBe('Stopped by Boss')
    expect(line.alert).toBeUndefined()
  })

  test('says who stopped it when the stop landed while a step ran', () => {
    const call = item({ kind: 'tool_call', callId: 'c1', tool: 'lookup', input: {} })
    const ended = (stoppedBy?: object) =>
      read([
        message('Look it up'),
        call,
        item({ kind: 'permission', callId: 'c1', answer: 'allow' }),
        item({
          kind: 'tool_result',
          callId: 'c1',
          isError: true,
          output: [{ type: 'text', text: 'Interrupted.' }],
        }),
        item({
          kind: 'interrupted',
          ...(stoppedBy === undefined ? {} : { meta: { [STOPPED_BY_META]: stoppedBy } }),
        }),
      ])
    const byBoss = ended({ kind: 'agent', agentId: 'boss' })
    expect(byBoss.view.entries.at(-1)).toMatchObject({
      type: 'interrupted',
      stopped: { kind: 'agent', agentId: 'boss' },
    })
    expect(byBoss.line.title).toBe('Stopped by Boss')
    expect(ended({ kind: 'person' }).line.title).toBe('Stopped by you')
    // An older journal says nothing of who: it was the person.
    expect(ended().line.title).toBe('Stopped by you')
  })

  test('says who stopped it once: on the closed line when there is work, under the message when there is none', () => {
    const stoppedByBoss = { meta: { [STOPPED_BY_META]: { kind: 'agent', agentId: 'boss' } } }
    const call = item({ kind: 'tool_call', callId: 'c2', tool: 'lookup', input: {} })
    const worked = read([
      message('Look it up'),
      call,
      item({ kind: 'permission', callId: 'c2', answer: 'allow' }),
      item({
        kind: 'tool_result',
        callId: 'c2',
        isError: true,
        output: [{ type: 'text', text: 'Interrupted.' }],
      }),
      item({ kind: 'interrupted', ...stoppedByBoss }),
    ])
    // The line says "Stopped by Boss", so the sentence under it would say it twice.
    expect(worked.line.title).toBe('Stopped by Boss')
    expect(endsDrawn(worked.turns[0]!)).toEqual([])
    // Without any work, no line says it: the sentence under the message is the only one.
    const bare = read([message('Hi'), item({ kind: 'interrupted', ...stoppedByBoss })])
    expect(endsDrawn(bare.turns[0]!).map((e) => e.type)).toEqual(['interrupted'])
  })

  test('is the person who stopped it when the journal does not say', () => {
    const { view } = read([message('Hi'), item({ kind: 'text', text: 'Hel', stopped: true })])
    expect(view.entries[1]).toMatchObject({ stopped: { kind: 'person' } })
  })

  test('leaves a reply that was not stopped as it was', () => {
    const { view, turns } = read([message('Hi'), item({ kind: 'text', text: 'Hello.' })])
    expect(view.entries[1]).not.toHaveProperty('stopped')
    expect(hasStoppedReply(turns[0]!)).toBe(false)
  })

  test('is said by whom stopped it', () => {
    expect(stoppedWords({ kind: 'person' }, name)).toBe('Stopped by you')
    expect(stoppedWords({ kind: 'agent', agentId: 'boss' }, name)).toBe('Stopped by Boss')
    expect(stoppedWords({ kind: 'agent', agentId: 'gone' }, name)).toBe(
      'Stopped by another Wicamarade',
    )
  })
})
