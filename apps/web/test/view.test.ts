// What a conversation shows the person, from journals shaped as the harness writes them.

import { describe, expect, test } from 'bun:test'
import {
  type Item,
  reasoningChannel,
  replyChannel,
} from '@workers-intelligence-commons/wica-client'
import { conversationView, heldBehindRequest } from '../src/conversation/view.ts'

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

  test('holds back the messages written after it, and none once it is answered', () => {
    const ask = [
      message('Write it down'),
      call('c1', 'write_note'),
      item({ kind: 'permission', callId: 'c1', answer: 'pending' }),
    ]
    const said = message('Yes, go ahead')
    const waiting = conversationView([...ask, said], none).entries
    expect(heldBehindRequest(waiting)).toEqual(new Set([`${said.id}`]))
    // The message before the request was read; the one after it is not held once it is answered.
    const answered = [
      ...ask,
      said,
      item({ kind: 'permission', callId: 'c1', answer: 'allow', decidedBy: 'person' }),
    ]
    expect(heldBehindRequest(conversationView(answered, none).entries).size).toBe(0)
  })

  test('shows a request the person answered with a sentence as answered in words, not refused', () => {
    const items = [
      message('Write it down'),
      call('c1', 'write_note'),
      item({ kind: 'permission', callId: 'c1', answer: 'pending' }),
      item({
        kind: 'permission',
        callId: 'c1',
        answer: 'deny',
        reason: 'Answered in words.',
        decidedBy: 'person',
        meta: { wake: { kind: 'person', sentence: true } },
      }),
    ]
    expect(conversationView(items, none).entries.at(-1)).toMatchObject({
      type: 'tool',
      refusedBy: 'words',
    })
    // A refusal by the button is still a refusal.
    const pressed = items.map((it) =>
      it.kind === 'permission' && it.answer === 'deny' ? { ...it, meta: undefined } : it,
    ) as Item[]
    expect(conversationView(pressed, none).entries.at(-1)).toMatchObject({ refusedBy: 'person' })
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
    const live = new Map([[replyChannel(items[2]!.id), 'Writ']])
    const view = conversationView(items, live)
    expect(view.entries.map((e) => e.type)).toEqual(['person', 'assistant', 'person', 'assistant'])
    expect(view.entries.at(-1)).toMatchObject({ text: 'Writ', streaming: true })
    expect(view.working).toBe(true)
  })

  test('starts a conversation that has no item yet', () => {
    const view = conversationView([], new Map([[replyChannel(undefined), 'Hi']]))
    expect(view.entries).toMatchObject([{ type: 'assistant', text: 'Hi', streaming: true }])
  })
})

describe('a thought the model writes now', () => {
  const asked = message('Why?')

  test('shows as it comes, and is over once the reply begins', () => {
    const thinking = conversationView([asked], new Map([[reasoningChannel(asked.id), 'Bec']]))
    expect(thinking.entries.at(-1)).toMatchObject({
      type: 'reasoning',
      text: 'Bec',
      streaming: true,
    })
    expect(thinking.doing).toBe('Thinking…')
    const writing = conversationView(
      [asked],
      new Map([
        [reasoningChannel(asked.id), 'Because.'],
        [replyChannel(asked.id), 'It'],
      ]),
    )
    expect(writing.entries.slice(1)).toMatchObject([
      { type: 'reasoning', streaming: false },
      { type: 'assistant', streaming: true },
    ])
    expect(writing.doing).toBe('Writing its reply…')
  })

  test('is one step, under one key, when it is stored before its live text ends', () => {
    const live = new Map([[reasoningChannel(asked.id), 'Because.']])
    const stored = item({ kind: 'reasoning', text: 'Because.' })
    const keys = (items: readonly Item[]) =>
      conversationView(items, live).entries.flatMap((e) => (e.type === 'reasoning' ? [e.key] : []))
    expect(keys([asked, stored])).toEqual(keys([asked]))
    expect(keys([asked])).toHaveLength(1)
  })

  test('stays when a message arrives while it is written', () => {
    const live = new Map([[reasoningChannel(asked.id), 'Bec']])
    expect(conversationView([asked, message('And this?')], live).entries).toContainEqual(
      expect.objectContaining({ type: 'reasoning', text: 'Bec' }),
    )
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

  test('tells the person which tools ran in the part cut, as calls and not as their text', () => {
    const ran = context(
      [
        'Before the person changed this conversation, it went on past this point, and these tool calls ran there. What they did stays done:',
        '- notion__search {"query":"greenhouse receipts"} returned: [{"page":"Glass panes","price":96}]',
        '- send_mail {"to":"a@b.c"} failed: no server',
      ].join('\n'),
      'ran',
    )
    const [entry] = conversationView([ran], none).entries
    expect(entry).toMatchObject({
      type: 'wake',
      ran: [{ tool: 'notion__search' }, { tool: 'send_mail' }],
    })
    expect(entry && 'text' in entry ? entry.text : '').not.toMatch(/[{}[\]"]|notion__/u)
  })
})

test("shows the model's reasoning as its own entry, which the page folds", () => {
  const items = [message('Why?'), item({ kind: 'reasoning', text: ' Because. ' })]
  expect(conversationView(items, none).entries.at(-1)).toMatchObject({
    type: 'reasoning',
    text: 'Because.',
  })
})

describe("a tool of Wica's own", () => {
  const reached = {
    id: 'c',
    at: '2026-12-19T10:00:00.000Z',
    kind: 'tool_call',
    callId: 'connect',
    tool: 'use_wica_tool',
    input: { tool: 'connect_service', input: { catalogId: 'notion' } },
    mode: 'awaited',
  } as const
  const wait = { for: 'sign-in', connector: 'n1', account: 'a1', name: 'Notion' } as const

  test('asks for the person’s agreement as itself, whichever way the agent reached it', () => {
    const pending = {
      id: 'p',
      at: reached.at,
      kind: 'permission',
      callId: 'connect',
      answer: 'pending',
    }
    expect(conversationView([reached, pending] as never, new Map())).toMatchObject({
      waiting: true,
      entries: [{ type: 'approval', tool: 'connect_service', input: { catalogId: 'notion' } }],
    })
  })

  test('waits for a sign-in until the person comes back', () => {
    const question = {
      id: 'q',
      at: reached.at,
      kind: 'tool_question',
      callId: 'connect',
      question: { type: 'wica_wait', service: 'connect_service', wait },
    }
    expect(conversationView([reached, question] as never, new Map())).toMatchObject({
      waiting: true,
      working: false,
      entries: [{ type: 'wait', tool: 'connect_service', wait }],
    })
    const back = { id: 'b', at: reached.at, kind: 'tool_answer', callId: 'connect', answer: {} }
    expect(conversationView([reached, question, back] as never, new Map())).toMatchObject({
      waiting: false,
      working: true,
      doing: 'Connecting a service…',
    })
  })
})
