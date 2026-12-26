import { describe, expect, test } from 'bun:test'
import type { Item, ModelRequest } from '@workers-intelligence-commons/harness'
import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { Effect, Stream } from 'effect'
// The SDK does not export the prompt it asks a summary with; Wica recognizes it by its start.
import { SUMMARY_PROMPT } from '../../../../vendor/wic-agent-sdk/packages/harness/src/view.ts'
import {
  encryptPayload,
  fromBase64Url,
  vapidAuthorization,
} from '../../src/agents/adapters/web-push/channel.ts'
import {
  isSummaryRequest,
  memoryBlock,
  requestedRange,
  SUMMARY_PROMPT_START,
  withPinnedMemory,
} from '../../src/agents/compaction.ts'
import { searchItems } from '../../src/agents/history.ts'
import { createNotifier } from '../../src/agents/notifier.ts'
import type {
  AgentStore,
  HeldNotification,
  NotificationSettings,
  Timer,
} from '../../src/agents/port.ts'
import { quietUntil, route } from '../../src/agents/routing.ts'
import { firing, plan, postponed } from '../../src/agents/timers.ts'
import { inputOf, messageWake, WAKE_META, withWakeSource } from '../../src/agents/wakes.ts'
import { ok } from '../../src/result.ts'
import { p256, subscription } from './keys.ts'

const at = (iso: string) => new Date(iso)
const item = (id: string, body: Record<string, unknown>): Item =>
  ({ id, at: '2026-12-05T10:00:00.000Z', ...body }) as Item

/** Moves the time `timer` waits for now. */
const moving = (timer: Timer | undefined, to: string, now: Date) =>
  postponed(timer, { from: timer?.nextAt.toISOString() ?? '', at: to }, now)

describe('timers', () => {
  const timer = {
    id: 't',
    agentId: 'a',
    setBy: 'agent' as const,
    note: '',
    everyMs: null,
    movedFrom: null,
  }

  test('a timer not yet due does not fire', () => {
    expect(
      firing({ ...timer, nextAt: at('2026-12-05T11:00:00Z') }, at('2026-12-05T10:00:00Z')),
    ).toBeNull()
  })

  test('a timer that fires once moves to any moment to come', () => {
    const now = at('2026-12-05T10:00:00Z')
    const waits = { ...timer, nextAt: at('2026-12-05T11:00:00Z') }
    // Sooner than it was is as good, as long as it is to come.
    expect(moving(waits, '2026-12-05T10:30:00Z', now)).toEqual({
      nextAt: at('2026-12-05T10:30:00Z'),
      movedFrom: null,
    })
    for (const [moved, to] of [
      [waits, '2026-12-05T10:00:00Z'],
      [waits, 'tomorrow'],
      [undefined, '2026-12-05T12:00:00Z'],
    ] as const)
      expect(moving(moved, to, now)).toMatchObject({ _tag: 'InvalidTimer' })
  })

  describe('one time of a timer that repeats, moved', () => {
    const DAY = 86_400_000
    /** Every day at 8:00, from the 6th. */
    const daily: Timer = { ...timer, nextAt: at('2026-12-06T08:00:00Z'), everyMs: DAY }
    const now = at('2026-12-05T10:00:00Z')
    const moved = (from: Timer, to: string, when = now): Timer => {
      const done = moving(from, to, when)
      if ('_tag' in done) throw new Error(done.reason)
      return { ...from, ...done }
    }

    test('fires there, and the times after it keep their hours', () => {
      const once = moved(daily, '2026-12-06T11:30:00Z')
      expect(firing(once, at('2026-12-06T08:00:00Z'))).toBeNull()
      expect(firing(once, at('2026-12-06T11:30:10Z'))).toEqual({
        missed: 0,
        last: at('2026-12-06T11:30:00Z'),
        next: at('2026-12-07T08:00:00Z'),
      })
    })

    test('counts from where it was first, however many times it moves, and can go back there', () => {
      const twice = moved(moved(daily, '2026-12-06T11:00:00Z'), '2026-12-06T20:00:00Z')
      expect(firing(twice, at('2026-12-06T20:00:00Z'))?.next).toEqual(at('2026-12-07T08:00:00Z'))
      expect(moved(twice, '2026-12-06T08:00:00Z')).toEqual(daily)
    })

    test('moved as far as the time after it, is one with it', () => {
      const met = moved(daily, '2026-12-07T08:00:00Z')
      expect(firing(met, at('2026-12-07T08:00:00Z'))).toEqual({
        missed: 0,
        last: at('2026-12-07T08:00:00Z'),
        next: at('2026-12-08T08:00:00Z'),
      })
    })

    test('does not move past the time after it, not even in two steps', () => {
      const met = moved(daily, '2026-12-07T08:00:00Z')
      for (const from of [daily, met])
        expect(moving(from, '2026-12-07T08:01:00Z', now)).toMatchObject({ _tag: 'InvalidTimer' })
    })

    test('moved to the same minute as the time after it, on either side, is one with it', () => {
      const seconds: Timer = { ...daily, nextAt: at('2026-12-06T08:00:41Z') }
      for (const to of ['2026-12-07T08:00:00Z', '2026-12-07T08:00:59Z'])
        expect(moving(seconds, to, now)).toEqual({
          nextAt: at('2026-12-07T08:00:41Z'),
          movedFrom: seconds.nextAt,
        })
      // The minute before is another time.
      expect(moving(seconds, '2026-12-07T07:59:59Z', now)).toMatchObject({
        nextAt: at('2026-12-07T07:59:59Z'),
      })
    })

    test('asked about another time than the one it waits for, does not move and says which', () => {
      const move = { from: '2026-12-05T08:00:00Z', at: '2026-12-06T09:00:00Z' }
      const refused = postponed(daily, move, now)
      expect(refused).toMatchObject({ _tag: 'TimerMoved' })
      expect(refused).toHaveProperty('reason', expect.stringContaining('2026-12-06T08:00:00.000Z'))
      expect(postponed(daily, { ...move, from: 'today' }, now)).toMatchObject({
        _tag: 'InvalidTimer',
      })
    })

    test('moved sooner, does not fire a second time where it was', () => {
      const sooner = moved(daily, '2026-12-05T18:00:00Z')
      expect(firing(sooner, at('2026-12-05T18:00:00Z'))?.next).toEqual(at('2026-12-07T08:00:00Z'))
    })

    test('found late, fires once and says which times it missed', () => {
      const once = moved(daily, '2026-12-06T11:30:00Z')
      expect(firing(once, at('2026-12-08T09:00:00Z'))).toEqual({
        missed: 2,
        last: at('2026-12-08T08:00:00Z'),
        next: at('2026-12-09T08:00:00Z'),
      })
    })

    test('already late, moves no later than the next time still to come', () => {
      const late = at('2026-12-09T10:00:00Z')
      expect(moving(daily, '2026-12-10T08:01:00Z', late)).toMatchObject({ _tag: 'InvalidTimer' })
      const once = moved(daily, '2026-12-09T12:00:00Z', late)
      expect(firing(once, at('2026-12-09T12:00:00Z'))).toEqual({
        missed: 0,
        last: at('2026-12-09T12:00:00Z'),
        next: at('2026-12-10T08:00:00Z'),
      })
    })
  })

  test('a repeating timer missed many times fires once, and next after now', () => {
    const repeating = { ...timer, nextAt: at('2026-12-05T10:00:00Z'), everyMs: 3_600_000 }
    expect(firing(repeating, at('2026-12-05T13:30:00Z'))).toEqual({
      missed: 3,
      last: at('2026-12-05T13:00:00Z'),
      next: at('2026-12-05T14:00:00Z'),
    })
    expect(
      firing({ ...timer, nextAt: at('2026-12-05T10:00:00Z') }, at('2026-12-06T00:00:00Z')),
    ).toEqual({
      missed: 0,
      last: at('2026-12-05T10:00:00Z'),
      next: null,
    })
  })

  test('plans a date, a delay or a period, and refuses a tight loop', () => {
    const now = at('2026-12-05T10:00:00Z')
    expect(plan({ inMinutes: 30 }, now)).toEqual({
      nextAt: at('2026-12-05T10:30:00Z'),
      everyMs: null,
    })
    expect(plan({ everyMinutes: 60 }, now)).toEqual({
      nextAt: at('2026-12-05T11:00:00Z'),
      everyMs: 3_600_000,
    })
    expect(plan({ at: '2026-12-24T18:00:00Z' }, now)).toEqual({
      nextAt: at('2026-12-24T18:00:00Z'),
      everyMs: null,
    })
    expect('error' in plan({ everyMinutes: 0.5 }, now)).toBe(true)
    expect('error' in plan({ at: 'tomorrow' }, now)).toBe(true)
    expect('error' in plan({}, now)).toBe(true)
  })
})

describe('notification routing', () => {
  const settings: NotificationSettings = {
    targets: [
      { channel: 'email', address: 'a@example.org', minimum: 'low' },
      { channel: 'ntfy', server: 'https://ntfy.sh', topic: 't', minimum: 'high' },
    ],
    // From 22:00 to 07:00 in Paris, only urgent notifications pass.
    quietHours: { from: 22 * 60, to: 7 * 60, timeZone: 'Europe/Paris', passes: 'high' },
  }

  test('sends to the targets whose minimum the urgency reaches', () => {
    const noon = at('2026-12-05T11:00:00Z')
    expect(route(settings, 'normal', noon)).toEqual({
      kind: 'send',
      targets: settings.targets.slice(0, 1),
    })
    expect(route(settings, 'high', noon)).toEqual({ kind: 'send', targets: settings.targets })
  })

  test('holds what quiet hours do not pass until they end, across midnight', () => {
    // 23:30 in Paris in winter is 22:30 UTC; the quiet hours end at 06:00 UTC.
    const night = at('2026-12-05T22:30:00Z')
    expect(route(settings, 'normal', night)).toEqual({
      kind: 'hold',
      until: at('2026-12-06T06:00:00Z'),
    })
    expect(route(settings, 'high', night).kind).toBe('send')
    expect(quietUntil(settings.quietHours!, at('2026-12-05T12:00:00Z'))).toBeNull()
  })

  test('quiet hours that let nothing through hold even an urgent notification', () => {
    const quiet = settings.quietHours!
    const silent: NotificationSettings = {
      ...settings,
      quietHours: { ...quiet, passes: 'nothing' },
    }
    expect(route(silent, 'high', at('2026-12-05T22:30:00Z'))).toEqual({
      kind: 'hold',
      until: at('2026-12-06T06:00:00Z'),
    })
    expect(route(silent, 'high', at('2026-12-05T11:00:00Z')).kind).toBe('send')
  })

  test('the notifier holds a notification, then sends it once the quiet hours end', async () => {
    const held: HeldNotification[] = []
    const sent: string[] = []
    let now = at('2026-12-05T22:30:00Z')
    const store = {
      notificationSettings: async () => ok(settings),
      holdNotification: async (n: HeldNotification) => ok(void held.push(n)),
      dueNotifications: async (t: Date) => ok(held.filter((n) => n.until <= t)),
      releaseNotification: async (id: string) =>
        ok(
          void held.splice(
            held.findIndex((n) => n.id === id),
            1,
          ),
        ),
    } as unknown as AgentStore
    const notifier = createNotifier({
      store,
      channels: [{ channel: 'email', send: async (_t, n) => ok(void sent.push(n.text)) }],
      now: () => now,
      newId: () => 'n1',
    })
    const notification = {
      personId: 'ada',
      agentId: 'a',
      title: 't',
      text: 'later',
      urgency: 'normal' as const,
    }
    expect(value(await notifier.notify(notification))).toEqual({
      kind: 'held',
      until: at('2026-12-06T06:00:00Z'),
    })
    expect(value(await notifier.releaseHeld())).toBe(0)
    now = at('2026-12-06T06:00:00Z')
    expect(value(await notifier.releaseHeld())).toBe(1)
    expect(sent).toEqual(['later'])
    expect(held).toEqual([])
  })
})

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

describe('history search', () => {
  const items = [
    item('1', {
      kind: 'message',
      parts: [{ type: 'text', text: 'The invoice from Acme is late' }],
    }),
    item('2', { kind: 'text', text: 'I will write to Acme.' }),
    item('3', {
      kind: 'compacted',
      from: '1',
      to: '2',
      summary: 'Invoice from Acme, late; email sent.',
    }),
    item('4', {
      kind: 'tool_result',
      callId: 'c',
      output: [{ type: 'text', text: 'receipt' }],
      receipt: true,
    }),
  ]

  test('ranks by the share of words found, summaries included', () => {
    const hits = searchItems(items, 'acme invoice', { limit: 10 })
    expect(hits.map((h) => [h.id, h.score])).toEqual([
      ['1', 1],
      ['3', 1],
      ['2', 0.5],
    ])
  })

  test('adds closeness of meaning when vectors are given', () => {
    const meaning = {
      query: [1, 0],
      items: new Map([
        ['2', [1, 0]],
        ['1', [0, 1]],
      ]),
    }
    expect(searchItems(items, 'payment', { limit: 1, meaning }).map((h) => h.id)).toEqual(['2'])
  })
})

describe('wake-ups', () => {
  test('the item an input writes carries the source of its wake-up', () => {
    const wake = messageWake([{ type: 'text', text: 'hi' }])
    const input = inputOf({ ...wake, seq: 3, agentId: 'a', queuedAt: new Date(0) }, new Date(0))
    expect(input.key).toBe('wake:a:3')
    const written = withWakeSource(
      [item('o', { kind: 'opened' }), item('m', { kind: 'message', parts: [] })],
      input,
      wake,
    )
    expect(written.map((i) => i.meta)).toEqual([undefined, { [WAKE_META]: { kind: 'person' } }])
    const model = [item('t', { kind: 'text', text: 'x' })]
    expect(withWakeSource(model, input, wake)).toEqual(model)
  })
})

const contextRequest = (text: string): ModelRequest => ({
  conversationId: 'c',
  instructions: '',
  tools: [],
  toolSearch: false,
  view: [
    item('x', {
      kind: 'context',
      role: 'user',
      trust: 'owner',
      parts: [{ type: 'text', text }],
    }) as never,
  ],
})

describe('compaction', () => {
  test("recognizes the SDK's own summary prompt", () => {
    expect(SUMMARY_PROMPT.startsWith(SUMMARY_PROMPT_START)).toBe(true)
  })

  test('the pinned memory joins every summary, and nothing else', async () => {
    const model = withPinnedMemory(
      scriptedModel(() => reply('Summary.')),
      async () => 'Zoé',
    )
    expect(isSummaryRequest(contextRequest(SUMMARY_PROMPT))).toBe(true)
    const textOf = async (r: ModelRequest) => {
      const events = await Effect.runPromise(Stream.runCollect(model.stream(r)))
      return [...events]
        .flatMap((e) => (e.type === 'part' && e.part.type === 'text' ? [e.part.text] : []))
        .join('')
    }
    expect(await textOf(contextRequest(SUMMARY_PROMPT))).toBe(`Summary.${memoryBlock('Zoé')}`)
    expect(await textOf(contextRequest('Hello'))).toBe('Summary.')
  })

  test('a requested compaction replaces what came after the last summary and before the call', () => {
    const items = [
      item('o', { kind: 'opened' }),
      item('m1', { kind: 'message', parts: [] }),
      item('t1', { kind: 'text', text: 'a' }),
      item('k', { kind: 'compacted', from: 'm1', to: 't1', summary: 's' }),
      item('m2', { kind: 'message', parts: [] }),
      item('t2', { kind: 'text', text: 'b' }),
      item('m3', { kind: 'message', parts: [] }),
      item('r', { kind: 'reasoning', text: 'think' }),
      item('call', {
        kind: 'tool_call',
        callId: 'c1',
        tool: 'compact_conversation',
        input: {},
        mode: 'awaited',
      }),
    ]
    expect(requestedRange(items, 'c1')).toEqual({ from: 'm2', to: 'm3' })
    expect(requestedRange(items.slice(0, 1).concat(items.slice(7)), 'c1')).toBeUndefined()
  })
})

const derive = async (
  s: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  n: number,
) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: s, info },
      await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      n * 8,
    ),
  )

const text = (v: string) => new TextEncoder().encode(v)

describe('Web Push', () => {
  test('encrypts a payload the subscription decrypts (RFC 8291)', async () => {
    const browser = await subscription()
    const body = await encryptPayload(new TextEncoder().encode('{"title":"hi"}'), browser)
    const salt = body.slice(0, 16)
    const keyLength = body[20] ?? 0
    const sender = body.slice(21, 21 + keyLength)
    const cipher = body.slice(21 + keyLength)
    const senderKey = await crypto.subtle.importKey(
      'raw',
      sender,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    )
    const shared = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'ECDH', public: senderKey },
        browser.keys.pair.privateKey,
        256,
      ),
    )
    const receiver = fromBase64Url(browser.p256dh)
    const info = new Uint8Array([...text('WebPush: info\0'), ...receiver, ...sender])
    const ikm = await derive(fromBase64Url(browser.auth), shared, info, 32)
    const cek = await derive(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16)
    const nonce = await derive(salt, ikm, text('Content-Encoding: nonce\0'), 12)
    const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
    const plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher),
    )
    expect(new TextDecoder().decode(plain.slice(0, -1))).toBe('{"title":"hi"}')
    expect(plain.at(-1)).toBe(2)
  })

  test('signs the push request with the VAPID key for the push service', async () => {
    const vapid = await p256()
    const header = await vapidAuthorization(
      'https://push.example.org/send/abc',
      {
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
        subject: 'mailto:wica@example.org',
      },
      new Date('2026-12-05T10:00:00Z'),
    )
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/u.exec(header) ?? []
    expect(k).toBe(vapid.publicKey)
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(jwt?.split('.')[1] ?? '')))
    expect(claims).toEqual({
      aud: 'https://push.example.org',
      sub: 'mailto:wica@example.org',
      exp: Date.parse('2026-12-05T22:00:00Z') / 1000,
    })
  })
})
