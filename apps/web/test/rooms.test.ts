// What the rooms show, from the pure parts of the interface: the presence of a Wicamarade, its
// unread replies, the live line, what the dock lists, the cost
// of the month, the layout of a width and the time a toast stays.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { plainSent } from '../src/conversation/plain.ts'
import { toolAsk, toolDoing, toolLabel } from '../src/conversation/tool-label.ts'
import { conversationView } from '../src/conversation/view.ts'
import { markdownFileName } from '../src/rooms/backroom.ts'
import { costNote, costSentence, share } from '../src/rooms/cost.ts'
import { presenceOf } from '../src/rooms/presence.ts'
import { forReader, roomStateOf, waitingCount } from '../src/rooms/watch.tsx'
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

  test('says that a Wicamarade chose not to answer another one, in words', () => {
    expect(toolLabel('stay_silent')).toBe('Chose not to answer another Wicamarade')
    expect(toolDoing('stay_silent')).toBe('Choosing not to answer another Wicamarade')
  })

  test('says the name of a tool as words, never as the name the model calls', () => {
    expect(toolDoing('write_note')).toBe('Using “Write note”')
    expect(toolLabel('write_note')).toBe('Used “write note”')
    expect(toolLabel('notion_work__searchPages')).toBe('Notion work › search pages')
    expect(toolAsk('write_note')).toBe('May it use the tool “Write note”?')
    const general = { path: 'own/./general.md', text: 'Answer in one word.' }
    expect(toolAsk('save_note', general)).toBe('Changing how it behaves: allow it?')
    expect(toolLabel('edit_note', general)).toBe('Changed how it behaves')
    expect(toolAsk('move_note', { path: 'own/new.md', to: 'agent/a1//general.md' })).toBe(
      'Changing how a Wicamarade behaves: allow it?',
    )
    expect(toolAsk('save_note', { path: 'own/garden/general.md' })).toBe(
      'Writing a note: allow it?',
    )
    expect(toolAsk('notion_work__create_page')).toBe('May it use Notion work to create page?')
    expect(toolAsk('read_note')).toBe('Reading a note: allow it?')
  })

  test('shows what a call would send as named lines, never as JSON', () => {
    expect(plainSent({ text: 'Buy tomatoes', due_date: '2026-12-10', urgent: true }).lines).toEqual(
      [
        { name: 'Text', value: 'Buy tomatoes', level: 0 },
        { name: 'Due date', value: '10 December 2026', level: 0 },
        { name: 'Urgent', value: 'yes', level: 0 },
      ],
    )
    expect(plainSent(undefined).lines).toEqual([])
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

  test('does not wait for a Viewer, who may not answer: nothing counts, and the Wicamarade is idle for them', () => {
    const asking = roomStateOf(
      conversationView(
        [
          message('Write it down'),
          item({ kind: 'text', text: 'Asking.' }),
          call('c1', 'write_note'),
        ].concat(item({ kind: 'permission', callId: 'c1', answer: 'pending' })),
        none,
      ),
      false,
      1,
    )
    expect(asking.requests).toHaveLength(1)
    expect(waitingCount(new Map([['a', asking]]))).toBe(1)
    const read = forReader(asking)
    expect(read.requests).toEqual([])
    expect(read.presence).toBe('idle')
    expect(waitingCount(new Map([['a', read]]))).toBe(0)
    // Resuming after a failure is refused to them like an answer, so it does not wait for them.
    const failed = roomStateOf(
      conversationView([message('Hi'), item({ kind: 'model_failed', error: '401' })], none),
      false,
      0,
    )
    expect(waitingCount(new Map([['a', failed]]))).toBe(1)
    expect(forReader(failed)).toMatchObject({ failure: null, presence: 'idle' })
    expect(waitingCount(new Map([['a', forReader(failed)]]))).toBe(0)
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
})

describe('the dock', () => {
  test('names the file of a conversation from its title', () => {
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
