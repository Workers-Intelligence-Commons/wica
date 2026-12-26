// What makes a story of the hall and what does not, from journals as Wica writes them: which
// answers are news, in which order the stories come, and where the person's words go (the
// wica-interface skill, "What waits is a pile of stories").

import { describe, expect, test } from 'bun:test'
import type { AgentRow, ChannelRow, Item } from '@workers-intelligence-commons/wica-client'
import { conversationView, type Request } from '../src/conversation/view.ts'
import { newsOf, placeOfCount, repliesIn, seenWithoutGap } from '../src/rooms/news.ts'
import {
  addressed,
  crowdOf,
  keyOf,
  pileWords,
  storiesOf,
  type Story,
  storyFrom,
  waitingOf,
  withHeld,
} from '../src/rooms/waiting.ts'
import { roomStateOf } from '../src/rooms/watch.tsx'

const at = '2026-12-05T10:00:00.000Z'
let n = 0
const item = (body: Record<string, unknown>): Item => ({ id: `i${++n}`, at, ...body }) as Item
const said = (text: string, actionId = `m${n}`) =>
  item({ kind: 'message', parts: [{ type: 'text', text }], meta: { wake: { actionId } } })
const reply = (text: string) => item({ kind: 'text', text })
const asks = (callId: string) =>
  item({
    kind: 'tool_call',
    callId,
    tool: 'ask_user',
    input: { kind: 'choice', question: 'Which day?', options: [{ label: 'Monday' }] },
    mode: 'awaited',
  })
const answer = (callId: string) =>
  item({ kind: 'tool_result', callId, output: [{ type: 'text', text: 'Monday' }] })

const seenUpTo = (upTo: number, alone: readonly number[] = []) => ({ journal: 'a', upTo, alone })
/** `seen`: how many items of the journal were seen, `null` when nothing counted it. */
const news = (items: readonly Item[], seen: number | null, answered: readonly string[] = []) =>
  newsOf(
    items,
    conversationView(items, new Map()),
    seen === null ? null : seenUpTo(seen),
    answered,
  ).map(({ text, places }) => ({ text, places }))

describe('the news of a room', () => {
  test('is each answer the person did not read, up to the reply it ends on', () => {
    const items = [said('One'), reply('First.'), said('Two'), reply('Second.'), reply('And more.')]
    expect(news(items, 0)).toEqual([
      { text: 'First.', places: [2] },
      { text: 'Second.\n\nAnd more.', places: [4, 5] },
    ])
    expect(news(items, 2)).toEqual([{ text: 'Second.\n\nAnd more.', places: [4, 5] }])
    expect(news(items, 5)).toEqual([])
    // A room nothing counted yet starts as seen.
    expect(news(items, null)).toEqual([])
  })

  test('is not what it says before a question, which is a story of its own', () => {
    expect(news([said('Plan it'), reply('One thing first.'), asks('q1')], 0)).toEqual([])
  })

  test('is not the reply to what the person answered in a story, but what comes after is', () => {
    const asked = [said('Plan it'), asks('q1')]
    const noted = [...asked, answer('q1'), reply('Noted.')]
    expect(news(noted, 0, ['q1'])).toEqual([])
    // Answered in its room, the same reply is news to a person who left before it came.
    expect(news(noted, 0)).toEqual([{ text: 'Noted.', places: [4] }])
    const sent = [...noted, said('Thanks', 'sent'), reply('You are welcome.')]
    expect(news(sent, 3, ['q1', 'sent'])).toEqual([])
    const later = [...sent, said('A clock wakes it', 'clock'), reply('It will freeze tonight.')]
    expect(news(later, 6, ['q1', 'sent'])).toEqual([
      { text: 'It will freeze tonight.', places: [8] },
    ])
  })

  test('leaves a new question from it to wait as a story', () => {
    const items = [said('Plan it'), asks('q1'), answer('q1'), reply('Noted.'), asks('q2')]
    const view = conversationView(items, new Map())
    expect(newsOf(items, view, seenUpTo(0), ['q1'])).toEqual([])
    const [story] = waitingOf([agent('a')], new Map([['a', roomStateOf(view, false, 0)]]))
    expect(story).toMatchObject({ kind: 'request', request: { callId: 'q2' } })
  })
})

const agent = (id: string) => ({ id, name: id.toUpperCase() }) as AgentRow
const channel = (id: string, held = false) =>
  ({ id, title: id, held, members: [] }) as unknown as ChannelRow
const ask = (who: string, key: string, seat?: string): Story => ({
  kind: 'request',
  agent: agent(who),
  request: { type: 'question', key, callId: key } as Request,
  ...(seat === undefined
    ? {}
    : { seat: { conversationId: `${seat}:${who}`, channel: channel(seat) } }),
})
const told = (who: string): Story => ({
  kind: 'result',
  agent: agent(who),
  journal: who,
  news: [{ key: 'k', text: 'Done.', places: [2] }],
})
const program = {
  kind: 'program',
  request: { caller: 'program:x', callId: 'p1', program: 'Agenda' },
} as Story

describe('the stories', () => {
  test('put what a program asks and a held channel after the requests, and the news last', () => {
    const waiting = withHeld([ask('a', '1'), told('b')] as Parameters<typeof withHeld>[0], [
      channel('kitchen', true),
      channel('attic'),
    ])
    const stories = storiesOf(waiting, [(program as Extract<Story, { kind: 'program' }>).request])
    expect(stories.map((story) => story.kind)).toEqual(['request', 'held', 'program', 'result'])
    expect(new Set(stories.map(keyOf)).size).toBe(4)
    expect(pileWords(stories)).toEqual({ title: '4 stories for you', asks: '3 need your answer' })
    expect(pileWords([told('b')])).toEqual({ title: '1 story for you', asks: null })
  })

  test('bring each Wicamarade once around the pile, with its first story', () => {
    const stories = [ask('a', '1'), ask('b', '2'), ask('a', '3'), program, told('a'), told('c')]
    expect(crowdOf(stories).map((crab) => [crab.agent.id, keyOf(crab.story)])).toEqual([
      ['a', 'request:a:1'],
      ['b', 'request:b:2'],
      ['c', 'result:c'],
    ])
  })

  test('go over what was answered meanwhile, and keep the news that was read', () => {
    const stories = [ask('a', '1'), ask('b', '2'), told('c')]
    const waits = new Set([keyOf(stories[0]!)])
    expect(storyFrom(stories, 0, 1, waits)).toBe(2)
    expect(storyFrom(stories, 2, 1, waits)).toBeNull()
    expect(storyFrom(stories, 2, -1, waits)).toBe(0)
    expect(storyFrom(stories, 2, -1, new Set())).toBeNull()
  })

  test('name the one the person answers when several ask in the same channel (ADR 0063)', () => {
    const stories = [ask('a', '1', 'kitchen'), ask('b', '2', 'kitchen'), ask('c', '3')]
    expect(addressed('Yes', stories[0]!, stories)).toBe('A, Yes')
    expect(addressed('Yes', stories[0]!, [stories[0]!, stories[2]!])).toBe('Yes')
    expect(addressed('Yes', stories[2]!, stories)).toBe('Yes')
  })
})

describe('what counts as seen', () => {
  const items = [said('One'), reply('First.'), said('Two'), reply('Second.'), reply('More.')]
  const view = conversationView(items, new Map())

  test('goes as far as nothing said before was missed', () => {
    const replies = repliesIn(items, view)
    expect(replies).toEqual([2, 4, 5])
    expect(seenWithoutGap(replies, seenUpTo(0))).toBeNull()
    // The last one was read in a story, the ones before were not.
    expect(seenWithoutGap(replies, seenUpTo(0, [5]))).toBeNull()
    expect(seenWithoutGap(replies, seenUpTo(0, [2, 5]))).toBe(2)
    expect(seenWithoutGap(replies, seenUpTo(2, [4, 5]))).toBe(5)
    expect(seenWithoutGap(replies, seenUpTo(5))).toBeNull()
  })

  test('begins with what an earlier Wica counted in this browser', () => {
    const replies = repliesIn(items, view)
    expect([0, 1, 3, 9].map((count) => placeOfCount(replies, count))).toEqual([0, 2, 5, 5])
  })
})
