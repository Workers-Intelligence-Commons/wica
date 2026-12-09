// What the rooms show, from the pure parts of the interface: the presence of a Wicamarade, its
// unread replies, the live line and the icons of a finished reply, what the dock lists, the cost
// of the month, the layout of a width and the time a toast stays.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import {
  inputLines,
  toolAsk,
  toolDoing,
  toolKind,
  toolLabel,
} from '../src/conversation/tool-label.ts'
import { groupTip, runningReasoning, shownEntries } from '../src/conversation/turns.ts'
import { conversationView, type Entry } from '../src/conversation/view.ts'
import { conversationMarkdown, markdownFileName, stepsOf } from '../src/rooms/backroom.ts'
import { costNote, costSentence, share } from '../src/rooms/cost.ts'
import { presenceOf } from '../src/rooms/presence.ts'
import { unreadOf } from '../src/rooms/unread.ts'
import { roomStateOf, waitingCount } from '../src/rooms/watch.tsx'
import { inOrganization, initialsOf } from '../src/shell/organization.tsx'
import { countdown } from '../src/ui/countdown.ts'
import { layoutOf } from '../src/ui/layout.ts'

let n = 0
const at = '2026-12-05T10:00:00.000Z'
const item = (body: Record<string, unknown>, when = at): Item =>
  ({ id: `i${++n}`, at: when, ...body }) as Item
const message = (text: string) => item({ kind: 'message', parts: [{ type: 'text', text }] })
const call = (callId: string, tool: string) =>
  item({ kind: 'tool_call', callId, tool, input: { q: 'tax' }, mode: 'awaited' })
const result = (callId: string, isError = false) =>
  item({ kind: 'tool_result', callId, output: [{ type: 'text', text: 'found' }], isError })
const text = (words: string) => item({ kind: 'text', text: words })
const none = new Map<string, string>()

describe('the live line', () => {
  test('says the tool the Wicamarade runs now, in the present', () => {
    const view = conversationView([message('Find it'), call('c1', 'search_conversations')], none)
    expect(view.working).toBe(true)
    expect(view.doing).toBe('Searching your conversations…')
  })

  test('says it writes while its reply streams, and thinks before a tool or a word', () => {
    expect(conversationView([message('Hi')], none).doing).toBe('Thinking…')
    const items = [message('Hi')]
    const streaming = new Map([[`after:${items[0]!.id}`, 'Hel']])
    expect(conversationView(items, streaming).doing).toBe('Writing its reply…')
  })

  test('is gone once the Wicamarade is done', () => {
    const view = conversationView([message('Hi'), text('Hello')], none)
    expect(view.doing).toBeNull()
  })

  test('names a Connector by its name while one of its tools runs', () => {
    expect(toolDoing('notion_work__search')).toBe('Using Notion work')
    expect(toolLabel('notion_work__search')).toBe('Notion work › search')
  })

  test('says the name of a tool as words, never as the name the model calls', () => {
    expect(toolDoing('write_note')).toBe('Using “Write note”')
    expect(toolLabel('write_note')).toBe('Used “write note”')
    expect(toolLabel('notion_work__searchPages')).toBe('Notion work › search pages')
    expect(toolAsk('write_note')).toBe('May it use the tool “Write note”?')
    expect(toolAsk('notion_work__create_page')).toBe('May it use Notion work to create page?')
    expect(toolAsk('read_memory')).toBe('Reading its memory: allow it?')
  })

  test('shows what a call would send as named lines, never as JSON', () => {
    expect(inputLines({ text: 'Buy tomatoes', due_date: '2026-12-10', urgent: true })).toEqual([
      { name: 'Text', value: 'Buy tomatoes' },
      { name: 'Due date', value: '2026-12-10' },
      { name: 'Urgent', value: 'yes' },
    ])
    expect(inputLines(undefined)).toEqual([])
  })
})

describe('a finished reply', () => {
  const items = [
    message('Find my notice'),
    item({ kind: 'reasoning', text: 'It is likely in my notes.' }),
    call('c1', 'read_memory'),
    result('c1'),
    call('c2', 'notion_work__search'),
    result('c2'),
    call('c3', 'notion_work__fetch'),
    result('c3', true),
    text('You owe nothing more.'),
  ]

  test('shows no call and no reasoning inline, but one icon per kind under the reply', () => {
    const view = conversationView(items, none)
    const shown = shownEntries(view.entries, view.working)
    expect(shown.map((s) => (s.kind === 'entry' ? s.entry.type : 'footer'))).toEqual([
      'person',
      'assistant',
    ])
    const footer = shown[1]?.kind === 'entry' ? shown[1].footer : null
    expect(footer?.reasoning).toEqual(['It is likely in my notes.'])
    expect(footer?.tools.map((t) => [t.icon, t.labels.length, t.failed])).toEqual([
      ['notebook', 1, 0],
      ['plug', 2, 1],
    ])
    expect(groupTip(footer!.tools[1]!)).toBe(
      'Notion work › search. Notion work › fetch. One failed',
    )
  })

  test('keeps its calls for the live line while the work goes on', () => {
    const working = conversationView(items.slice(0, 5), none)
    expect(working.working).toBe(true)
    const shown = shownEntries(working.entries, working.working)
    expect(shown.every((s) => s.kind === 'entry' && s.footer === null)).toBe(true)
    expect(shown.map((s) => (s.kind === 'entry' ? s.entry.type : 'footer'))).toEqual(['person'])
  })

  test('keeps the reasoning of the work going on behind the live line, and only that', () => {
    const earlier = [
      message('Hello'),
      item({ kind: 'reasoning', text: 'A greeting.' }),
      text('Hello!'),
    ]
    const working = conversationView([...earlier, ...items.slice(0, 5)], none)
    expect(runningReasoning(working.entries, working.working)).toEqual([
      'It is likely in my notes.',
    ])
    const done = conversationView(items, none)
    expect(runningReasoning(done.entries, done.working)).toEqual([])
  })

  test('steps back once the person writes again', () => {
    const view = conversationView([...items, message('Thanks')], none)
    const shown = shownEntries(view.entries, view.working)
    expect(shown.map((s) => s.past)).toEqual([true, true, false])
  })

  test('signs a reply once, however many parts the tools cut it into', () => {
    const view = conversationView(
      [message('Look it up'), text('Let me look.'), call('c1', 'read_memory'), text('Found it.')],
      none,
    )
    const shown = shownEntries(view.entries, view.working).flatMap((s) =>
      s.kind === 'entry' ? [[s.entry.type, s.continued, s.midway]] : [],
    )
    expect(shown).toEqual([
      ['person', false, false],
      ['assistant', false, true],
      ['assistant', true, false],
    ])
  })

  test('without a reply, gathers its icons on a line of their own', () => {
    const view = conversationView(
      [
        message('Note it'),
        call('c1', 'write_memory'),
        result('c1'),
        item({ kind: 'model_failed', error: 'Down' }),
      ],
      none,
    )
    const shown = shownEntries(view.entries, view.working)
    expect(shown.map((s) => s.kind)).toEqual(['entry', 'entry', 'footer'])
  })

  test('counts the calls of one kind of Wica tool together', () => {
    expect(toolKind('read_memory')).toEqual(toolKind('write_memory'))
    expect(toolKind('notion_a__x')).not.toEqual(toolKind('gmail_a__x'))
    expect(toolKind('something_else').icon).toBe('wrench')
  })
})

describe('the presence of a Wicamarade', () => {
  test('puts a request first, then its work, then whether it was stopped', () => {
    expect(presenceOf({ waiting: true, working: true, stopped: true })).toBe('waiting')
    expect(presenceOf({ waiting: false, working: true, stopped: true })).toBe('working')
    expect(presenceOf({ waiting: false, working: false, stopped: true })).toBe('stopped')
    expect(presenceOf({ waiting: false, working: false, stopped: false })).toBe('idle')
  })

  test('reads the requests, the newest reply and the replies unread from its conversation', () => {
    const items = [
      message('Hi'),
      text('Hello'),
      message('Plan it'),
      text('One question'),
      call('q1', 'ask_user'),
    ]
    const state = roomStateOf(conversationView(items, none), false, 1)
    expect(state.presence).toBe('waiting')
    expect(state.requests.map((r) => r.type)).toEqual(['question'])
    expect(state.unread).toBe(1)
    expect(state.lastReply?.text).toBe('One question')
    // The question waits for the person; the reply they did not read does not.
    expect(waitingCount(new Map([['a', state]]))).toBe(1)
  })

  test('waits for the person when the Wicamarade stopped on a failure, and counts it', () => {
    const items = [message('Hi'), item({ kind: 'model_failed', error: '401 invalid x-api-key' })]
    const state = roomStateOf(conversationView(items, none), false, 0)
    expect(state.presence).toBe('waiting')
    expect(state.failure).toBe('401 invalid x-api-key')
    expect(waitingCount(new Map([['a', state]]))).toBe(1)
    const resumed = roomStateOf(conversationView([...items, text('Hello')], none), false, 1)
    expect(resumed.failure).toBeNull()
  })

  test('counts no reply unread in a room this browser never counted', () => {
    expect(unreadOf(5, null)).toBe(0)
    expect(unreadOf(5, 3)).toBe(2)
    expect(unreadOf(2, 3)).toBe(0)
  })
})

describe('the dock', () => {
  const entries: Entry[] = [
    { type: 'person', key: 'p', text: 'Find it', files: [] },
    {
      type: 'tool',
      key: 't',
      at: '2026-12-05T10:02:00.000Z',
      tool: 'read_memory',
      input: {},
      state: 'error',
      output: null,
    },
    { type: 'assistant', key: 'a', text: 'Found.', streaming: false },
    { type: 'assistant', key: 'live', text: 'Wri', streaming: true },
  ]

  test('lists every call and every toast of the room by time', () => {
    const steps = stepsOf(entries, [
      { at: '2026-12-05T10:01:00.000Z', text: 'Notion is slow', warn: true },
    ])
    expect(steps.map((s) => [s.text, s.failed])).toEqual([
      ['Notion is slow', true],
      ['Read its memory', true],
    ])
  })

  test('writes the conversation as Markdown, without what is still being written', () => {
    expect(
      conversationMarkdown({
        title: 'Papers',
        replier: 'Papers',
        instructions: 'Be brief.',
        entries,
      }),
    ).toBe('# Papers\n\n## Instructions\n\nBe brief.\n\n## You\n\nFind it\n\n## Papers\n\nFound.\n')
    expect(
      conversationMarkdown({
        title: 'Papers',
        replier: 'Papers',
        instructions: null,
        entries: [
          { type: 'assistant', key: 'a', text: 'I will look.', streaming: false },
          { type: 'answered', key: 'q', question: 'Which day?', text: 'Monday' },
          { type: 'assistant', key: 'b', text: 'Booked.', streaming: false },
          { type: 'assistant', key: 'c', text: 'Anything else?', streaming: false },
        ],
      }),
    ).toBe(
      '# Papers\n\n## Papers\n\nI will look.\n\n## You\n\n> Which day?\n\nMonday\n\n## Papers\n\nBooked.\n\nAnything else?\n',
    )
    expect(markdownFileName('Tax notice 2025!')).toBe('tax-notice-2025.md')
    expect(markdownFileName('…')).toBe('conversation.md')
  })
})

describe('the cost of the month', () => {
  test('says the month, the amount and the limit', () => {
    const cost = { since: '2026-12-01T00:00:00.000Z', spent: 18.4, limit: 40 }
    expect(costSentence(cost)).toBe('December: $18.40 of your $40.00 limit')
    expect(share(cost)).toBeCloseTo(0.46)
    expect(share({ ...cost, limit: null })).toBeNull()
  })

  test('says so when nothing was spent yet, rather than showing an empty bar', () => {
    const empty = { since: '2026-12-01T00:00:00.000Z', spent: 0, limit: null }
    expect(costNote(empty)).toBe('Nothing spent on models yet this month. No limit is set.')
    expect(costNote({ ...empty, spent: 2 })).toBe('Spent on models this month. No limit is set.')
  })
})

describe('the frame', () => {
  test('has one layout per width, split at 768 and 1280 pixels', () => {
    expect([360, 767, 768, 1279, 1280, 1920].map(layoutOf)).toEqual([
      'phone',
      'phone',
      'tablet',
      'tablet',
      'desktop',
      'desktop',
    ])
  })

  test('names an organization on the rail by its initials', () => {
    expect(initialsOf('Neighbourhood association')).toBe('NA')
    expect(initialsOf('Family')).toBe('FA')
    expect(inOrganization({ organizationId: null }, null)).toBe(true)
    expect(inOrganization({ organizationId: 'f' }, null)).toBe(false)
  })
})

/** A clock the test moves by hand. */
function manualClock() {
  let now = 0
  const timers: { at: number; run: () => void; on: boolean }[] = []
  return {
    clock: {
      now: () => now,
      after: (ms: number, run: () => void) => {
        const timer = { at: now + ms, run, on: true }
        timers.push(timer)
        return () => {
          timer.on = false
        }
      },
    },
    pass(ms: number) {
      now += ms
      for (const t of timers)
        if (t.on && t.at <= now) {
          t.on = false
          t.run()
        }
    },
  }
}

describe('the time a toast stays', () => {
  test('runs out after 6 seconds nobody looks at it', () => {
    const time = manualClock()
    let gone = false
    countdown(6000, () => (gone = true), time.clock)
    time.pass(5999)
    expect(gone).toBe(false)
    time.pass(1)
    expect(gone).toBe(true)
  })

  test('holds while hovered or focused, then runs on from where it stopped', () => {
    const time = manualClock()
    let gone = false
    const timer = countdown(6000, () => (gone = true), time.clock)
    time.pass(4000)
    timer.hold()
    time.pass(10_000)
    expect(gone).toBe(false)
    timer.release()
    time.pass(1999)
    expect(gone).toBe(false)
    time.pass(1)
    expect(gone).toBe(true)
  })
})

describe('a tool to give', () => {
  test('is one that works: a Connector still waiting for its sign-in is not offered', async () => {
    const { usable } = await import('../src/rooms/gift.ts')
    expect(usable({ accounts: [{ status: 'sign-in' }] } as never)).toBe(false)
    expect(usable({ accounts: [{ status: 'sign-in' }, { status: 'ready' }] } as never)).toBe(true)
  })
})
