// What a conversation shows the person, from journals shaped as the harness writes them.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { conversationView, liveChannel } from '../src/conversation/view.ts'

let n = 0
const at = '2026-12-05T10:00:00.000Z'
const item = (body: Record<string, unknown>): Item => ({ id: `i${++n}`, at, ...body }) as Item
const message = (text: string) => item({ kind: 'message', parts: [{ type: 'text', text }] })
const call = (callId: string, tool: string, input: unknown = {}) =>
  item({ kind: 'tool_call', callId, tool, input, mode: 'awaited' })
const none = new Map<string, string>()
const types = (items: readonly Item[], live = none) =>
  conversationView(items, live).entries.map((e) => e.type)

describe('a call that needs the person', () => {
  test('waits as an approval, and the agent is not working meanwhile', () => {
    const items = [
      message('Write it down'),
      call('c1', 'write_note'),
      item({ kind: 'permission', callId: 'c1', answer: 'pending' }),
    ]
    const view = conversationView(items, none)
    expect(view.entries.map((e) => e.type)).toEqual(['person', 'approval'])
    expect(view.entries[1]).toMatchObject({ callId: 'c1', tool: 'write_note' })
    expect(view.working).toBe(false)
  })

  test('becomes a finished call once allowed and run', () => {
    const items = [
      message('Write it down'),
      call('c1', 'write_note'),
      item({ kind: 'permission', callId: 'c1', answer: 'pending' }),
      item({ kind: 'permission', callId: 'c1', answer: 'allow', decidedBy: 'person' }),
      item({ kind: 'tool_result', callId: 'c1', output: [{ type: 'text', text: 'Noted' }] }),
    ]
    const view = conversationView(items, none)
    expect(view.entries.at(-1)).toMatchObject({ type: 'tool', state: 'done' })
    // The model answers the result next.
    expect(view.working).toBe(true)
  })

  test('shows a refused call as failed', () => {
    const items = [
      call('c1', 'write_note'),
      item({ kind: 'permission', callId: 'c1', answer: 'deny', reason: 'No', decidedBy: 'person' }),
    ]
    expect(conversationView(items, none).entries).toMatchObject([{ type: 'tool', state: 'error' }])
  })

  test('asks an ask_user question until its answer arrives', () => {
    const question = { kind: 'confirm' as const, question: 'Now?' }
    const asked = [message('Plan it'), call('q1', 'ask_user', question)]
    const view = conversationView(asked, none)
    expect(view.entries.at(-1)).toEqual({
      type: 'question',
      key: asked[1]!.id,
      callId: 'q1',
      input: question,
    })
    expect(view.working).toBe(false)
    const answered = [
      ...asked,
      item({ kind: 'tool_result', callId: 'q1', output: [{ type: 'text', text: 'yes' }] }),
    ]
    // The answer stays in the conversation, under the question it answers.
    expect(types(answered)).toEqual(['person', 'tool', 'answered'])
    expect(conversationView(answered, none).entries.at(-1)).toMatchObject({
      question: 'Now?',
      text: 'yes',
    })
  })

  test("asks an MCP server's question until the person answers, then runs the call again", () => {
    const question = {
      type: 'mcp_elicitation',
      server: 'notes',
      tool: 'share',
      requests: { q1: { message: 'Share with whom?', mode: 'form', schema: {} } },
    } as const
    const asked = [
      message('Share it'),
      call('c1', 'notes__share'),
      item({ kind: 'permission', callId: 'c1', answer: 'allow', decidedBy: 'wica' }),
      item({ kind: 'tool_question', callId: 'c1', question, state: { via: 'connection' } }),
    ]
    const view = conversationView(asked, none)
    expect(view.entries.at(-1)).toEqual({
      type: 'server-question',
      key: asked[1]!.id,
      callId: 'c1',
      question,
    })
    expect(view.working).toBe(false)
    const answered = [...asked, item({ kind: 'tool_answer', callId: 'c1', answer: {} })]
    expect(conversationView(answered, none).entries.at(-1)).toMatchObject({
      type: 'tool',
      state: 'running',
    })
    expect(conversationView(answered, none).working).toBe(true)
  })
})

describe('text the model writes now', () => {
  test('appears after the item it follows, as working', () => {
    const items = [
      message('Hello'),
      item({ kind: 'text', text: 'Earlier answer' }),
      message('Again'),
    ]
    const live = new Map([[liveChannel(items[2]!.id), 'Writ']])
    const view = conversationView(items, live)
    expect(view.entries.map((e) => e.type)).toEqual(['person', 'assistant', 'person', 'assistant'])
    expect(view.entries.at(-1)).toMatchObject({ text: 'Writ', streaming: true })
    expect(view.working).toBe(true)
  })

  test('starts a conversation that has no item yet', () => {
    const view = conversationView([], new Map([[liveChannel(null), 'Hi']]))
    expect(view.entries).toMatchObject([{ type: 'assistant', text: 'Hi', streaming: true }])
  })
})

describe('the end of a turn', () => {
  test('an answer ends the work', () => {
    expect(
      conversationView([message('Hi'), item({ kind: 'text', text: 'Hello' })], none).working,
    ).toBe(false)
  })

  test('a failed model call can be resumed, and an interruption cannot', () => {
    const failed = conversationView(
      [message('Hi'), item({ kind: 'model_failed', error: 'Down' })],
      none,
    )
    expect(failed.resumable).toBe(true)
    expect(failed.entries.at(-1)).toMatchObject({ type: 'failure', text: 'Down' })
    const stopped = conversationView([message('Hi'), item({ kind: 'interrupted' })], none)
    expect(stopped.resumable).toBe(false)
    expect(stopped.working).toBe(false)
  })
})

describe('what Wica puts in the conversation', () => {
  test('the note of an agent given the conversation shows, and waits for the next message', () => {
    const thread = item({
      kind: 'context',
      role: 'user',
      trust: 'owner',
      defer: true,
      parts: [
        {
          type: 'text',
          text: 'This conversation goes on from the conversation "Taxes", which had no agent. What was said there follows.',
        },
      ],
    })
    const view = conversationView([thread], none)
    expect(view.entries).toMatchObject([
      { type: 'wake', text: expect.stringContaining('the conversation "Taxes"') },
    ])
    expect(view.working).toBe(false)
  })

  test('a timer that woke the agent names its source', () => {
    const woken = item({
      kind: 'context',
      role: 'user',
      trust: 'owner',
      parts: [{ type: 'text', text: 'Timer t1 fired: check the mail.' }],
      meta: { wake: { kind: 'timer' } },
    })
    const view = conversationView([woken], none)
    expect(view.entries).toMatchObject([
      { type: 'wake', text: expect.stringMatching(/^Woken by a timer/) },
    ])
    expect(view.working).toBe(true)
  })

  test('the opening item shows nothing, and reasoning shows folded', () => {
    const items = [
      item({
        kind: 'opened',
        conversationId: 'c',
        freeText: 'none',
        toolMode: 'fixed',
        instructions: '',
        tools: [],
        specs: [],
      }),
      message('Hi'),
      item({ kind: 'reasoning', text: 'thinking' }),
    ]
    expect(types(items)).toEqual(['person', 'reasoning'])
  })
})

const context = (text: string, rewrite: string) =>
  item({ kind: 'context', role: 'user', parts: [{ type: 'text', text }], meta: { rewrite } })

describe('a rewritten conversation (ADR 0033)', () => {
  test('leaves out the note that opens the new journal', () => {
    const opening = context('The person changed this conversation.', 'opening')
    expect(types([opening, message('Hi')])).toEqual(['person'])
  })

  test('tells the person which tools ran in the part cut', () => {
    const ran = context('Before the change, these ran:\n- send_mail {} returned: sent', 'ran')
    expect(conversationView([ran], none).entries).toMatchObject([
      {
        type: 'wake',
        text: 'Before your change, these tools ran. What they did stays done:\n- send_mail {} returned: sent',
      },
    ])
  })
})

test("shows the model's reasoning as its own entry, which the page folds", () => {
  const items = [message('Why?'), item({ kind: 'reasoning', text: ' Because. ' })]
  expect(conversationView(items, none).entries.at(-1)).toMatchObject({
    type: 'reasoning',
    text: 'Because.',
  })
})
