// What notifies the person, when, and what leaves once they saw it (ADR 0077), through the agents
// as a platform runs them: only the clock, the model and the network are the test's own.

import { describe, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { ok } from '../../src/result.ts'
import { sqliteSecretStore } from '../../src/secrets/adapters/sqlite/store.ts'
import { postgresSecretStore } from '../../src/secrets/adapters/postgres/store.ts'
import { createSecrets, rawMasterKey } from '../../src/platform/secrets.ts'
import { notificationChannels } from '../../src/platform/notifications.ts'
import { webPushKeys } from '../../src/agents/adapters/web-push/keys.ts'
import { computerChannel } from '../../src/agents/adapters/computer/channel.ts'
import { isDevice, type NotificationChannel } from '../../src/agents/port.ts'
import { inProcessLinks } from '../../src/machines/adapters/in-process/links.ts'
import type { Machine } from '../../src/machines/port.ts'
import { postgresAgentsStorage } from '../../src/platform/postgres.ts'
import { sqliteAgentsStorage } from '../../src/platform/sqlite.ts'
import { databases, peopled } from '../storage.ts'
import { agentsFixture } from './fixture.ts'
import { decrypted, subscription } from './keys.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const say = (text: string) => [{ type: 'text' as const, text }]
const ask = callTool('c1', 'ask_user', { kind: 'text', question: 'Which year?' })
const secretsOf = async (key = 7) => {
  const { db } = await databases.sqlite()
  const masterKey = rawMasterKey(async () => [new Uint8Array(32).fill(key)])
  return createSecrets({ store: sqliteSecretStore(db), masterKey, now: () => new Date() })
}
const HOUR = 60 * 60_000

type Told = { notification?: { id: string; kind: string; path: string }; waiting: string[] }

/** An agent whose person has two browsers, over a push service that keeps what each one reads. */
async function withBrowsers(script: Parameters<typeof agentsFixture>[0]['script']) {
  const phone = await subscription()
  const computer = await subscription()
  const read: { phone: Told[]; computer: Told[] } = { phone: [], computer: [] }
  const texts: string[] = []
  let gone: string | null = null
  let slow = 0
  const outward = (async (url: string, init: RequestInit) => {
    const name = new URL(url).pathname.slice(1) as 'phone' | 'computer'
    if (name === gone) return new Response(null, { status: 410 })
    // The first to leave takes the longest, as on a network that wavers.
    const wait = slow
    slow = 0
    await Bun.sleep(wait)
    const body = init.body as Uint8Array<ArrayBuffer>
    const message = await decrypted(body, name === 'phone' ? phone : computer)
    texts.push(message)
    read[name].push(JSON.parse(message) as Told)
    return new Response(null, { status: 201 })
  }) as unknown as typeof fetch
  const channels = notificationChannels({
    now: () => new Date('2026-12-05T10:00:00Z'),
    secrets: await secretsOf(),
    outward,
  })
  const fx = await agentsFixture({ script, channels })
  await fx.store.setNotificationSettings('ada', { targets: [], quietHours: null })
  const device = (name: 'phone' | 'computer', { p256dh, auth }: typeof phone) =>
    fx.agents.addNotificationDevice('ada', {
      channel: 'web-push',
      endpoint: `https://push.example.org/${name}`,
      keys: { p256dh, auth },
      name: `the ${name}`,
    })
  value(await device('phone', phone))
  value(await device('computer', computer))
  return {
    ...fx,
    read,
    texts,
    end: (name: 'phone' | 'computer') => (gone = name),
    slowly: (ms: number) => (slow = ms),
  }
}

/** The titles that reach the person of an agent made with a context, which `script` answers. */
const bornTitles = async (script: Parameters<typeof agentsFixture>[0]['script']) => {
  const fx = await agentsFixture({ script })
  const context = 'The papers of a bakery.'
  value(await fx.agents.create('ada', { name: 'Fournil', context }))
  await fx.elapse()
  value(await fx.agents.tick())
  const titles = fx.channel.sent.map(({ title }) => title)
  await fx.close()
  return titles
}

describe('what notifies', () => {
  test('a reply never does, and what an agent says after a timer woke it does, once', async () => {
    const fx = await agentsFixture({ script: () => reply('The plants are dry.') })
    const agent = value(await fx.agents.create('ada', { name: 'Garden' }))
    value(await fx.agents.send('ada', agent.id, say('Look at the plants')))
    await fx.elapse()
    expect(fx.channel.sent).toEqual([])

    value(await fx.agents.setTimer('ada', agent.id, { note: 'look again', inMinutes: 5 }))
    fx.clock.advance(5 * 60_000)
    value(await fx.agents.tick())
    await fx.elapse()
    expect(fx.channel.sent.map(({ title }) => title)).toEqual(['Garden tells you something'])
    const said = (await fx.items(agent.id)).findLast(({ kind }) => kind === 'text')
    expect(fx.channel.sent[0]?.path).toBe(`/ada/${agent.id}?at=${said?.id}`)

    // The next message of the person is answered with a reply, and tells nothing again.
    value(await fx.agents.send('ada', agent.id, say('Thank you')))
    await fx.elapse()
    value(await fx.agents.tick())
    expect(fx.channel.sent).toHaveLength(1)
    await fx.close()
  })

  test('a notification the agent sends does, once with the words around it', async () => {
    const words = { title: 'Rain', text: 'Take an umbrella.', urgency: 'high' }
    const fx = await agentsFixture({
      script: (request) =>
        request.view.at(-1)?.kind === 'message' || request.view.at(-1)?.kind === 'context'
          ? callTool('n1', 'notify', words)
          : reply('I told you about the rain.'),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Sky' }))
    value(await fx.agents.setTimer('ada', agent.id, { note: 'the sky', inMinutes: 5 }))
    fx.clock.advance(5 * 60_000)
    value(await fx.agents.tick())
    await fx.elapse()
    expect(fx.channel.sent.map(({ title, text }) => [title, text])).toEqual([
      ['Rain', 'Take an umbrella.'],
    ])
    await fx.close()
  })

  test('the first words of a new agent never do, and what it asks at its birth does, once', async () => {
    expect(await bornTitles(() => reply('Hello, I am new here.'))).toEqual([])
    expect(await bornTitles(() => ask)).toEqual(['Fournil asks you'])
  })

  test('nothing does in the conversation that makes a new agent, which the person is in', async () => {
    const fx = await agentsFixture({ script: () => ask })
    const { conversation } = value(await fx.agents.openNewcomer('ada', { organizationId: null }))
    value(await fx.agents.send('ada', conversation.id, say('My bakery')))
    await fx.elapse()
    expect((await fx.items(conversation.id)).some(({ kind }) => kind === 'tool_call')).toBe(true)
    expect(fx.channel.sent).toEqual([])
    await fx.close()
  })

  test('nothing does that the person saw, or answered, before it went', async () => {
    const fx = await agentsFixture({
      script: (request) => (request.view.at(-1)?.kind === 'message' ? ask : reply('Noted.')),
    })
    const seen = value(await fx.agents.create('ada', { name: 'Seen' }))
    value(await fx.agents.send('ada', seen.id, say('Taxes')))
    await fx.settle()
    const place = (await fx.items(seen.id)).findIndex(({ kind }) => kind === 'tool_call') + 1
    value(await fx.agents.markSeen('ada', [{ journal: seen.id, upTo: 0, alone: [place] }]))
    const answered = value(await fx.agents.create('ada', { name: 'Answered' }))
    value(await fx.agents.send('ada', answered.id, say('Taxes')))
    await fx.settle()
    value(await fx.agents.answer('ada', answered.id, 'c1', { kind: 'text', text: '2025' }))
    await fx.elapse()
    expect(fx.channel.sent).toEqual([])
    await fx.close()
  })

  test('Wicamarades held at the limit of replies do, once, and it leaves once they go on', async () => {
    const fx = await agentsFixture({ script: () => reply('And you?') })
    const [lead, helper] = [
      value(await fx.agents.create('ada', { name: 'Lead' })),
      value(await fx.agents.create('ada', { name: 'Helper' })),
    ]
    const talk = () => fx.agents.writeToAgent('ada', lead.id, helper.id, say('Seeds?'), 'known')
    const { id } = value(await talk())
    await fx.elapse()
    value(await talk())
    await fx.elapse()
    expect(fx.channel.sent).toMatchObject([
      { title: 'Lead and Helper wait for you', about: { kind: 'held' }, path: `/ada/c/${id}` },
    ])
    expect(value(await fx.agents.waitingNotifications('ada'))).toHaveLength(1)
    value(await fx.agents.letGoOn('ada', id))
    expect(value(await fx.agents.waitingNotifications('ada'))).toEqual([])
    // They talk again until the limit, which is another thing to tell.
    await fx.elapse()
    expect(fx.channel.sent).toHaveLength(2)
    // The words of the person let them go on too.
    value(await fx.agents.send('ada', id, say('Stop there')))
    expect(value(await fx.agents.waitingNotifications('ada'))).toEqual([])
    await fx.settle()
    await fx.close()
  })

  test('one that quiet hours hold goes when they end, unless it was seen', async () => {
    const fx = await agentsFixture({ script: () => ask })
    const settings = value(await fx.agents.notificationSettings('ada'))
    const quietHours = { from: 9 * 60, to: 12 * 60, timeZone: 'UTC', passes: 'high' as const }
    value(await fx.store.setNotificationSettings('ada', { ...settings, quietHours }))
    for (const name of ['One', 'Two']) {
      const agent = value(await fx.agents.create('ada', { name }))
      value(await fx.agents.send('ada', agent.id, say('Taxes')))
      await fx.elapse()
      if (name === 'One')
        value(await fx.agents.markSeen('ada', [{ journal: agent.id, upTo: 99, alone: [] }]))
    }
    expect(fx.channel.sent).toEqual([])
    expect(value(await fx.agents.tick())).toEqual(new Date('2026-12-05T12:00:00.000Z'))
    fx.clock.advance(2 * HOUR)
    value(await fx.agents.tick())
    await fx.settle()
    expect(fx.channel.sent.map(({ title }) => title)).toEqual(['Two asks you'])
    await fx.close()
  })

  test('a process that ends before it sends leaves it to another', async () => {
    const fx = await agentsFixture({ script: () => ask })
    const agent = value(await fx.agents.create('ada', { name: 'Taxes' }))
    value(await fx.agents.send('ada', agent.id, say('Taxes')))
    await fx.settle()
    fx.clock.advance(HOUR)
    const other = fx.another()
    await Promise.all([other.tick(), fx.agents.tick(), other.tick()])
    await fx.settle()
    expect(fx.channel.sent).toHaveLength(1)
    await fx.close()
  })
})

const at = (address: string) =>
  ({ channel: 'email', address: `${address}@example.org`, minimum: 'low' }) as const

/** Ada's two devices never answer; Bob's channel keeps what it is given. */
const withSilence = async () => {
  const told: string[] = []
  const silence = Promise.withResolvers<void>()
  const channel: NotificationChannel = {
    channel: 'email',
    send: async (target, { title }) => {
      const { address } = target as { address: string }
      if (address.startsWith('silent')) await silence.promise
      told.push(`${address}: ${title}`)
      return { ok: true, value: undefined }
    },
  }
  const fx = await agentsFixture({ script: () => ask, channels: [channel] })
  const none = { quietHours: null }
  const adas = { targets: [at('silent1'), at('silent2')], ...none }
  value(await fx.store.setNotificationSettings('ada', adas))
  value(await fx.store.setNotificationSettings('bob', { targets: [at('bob')], ...none }))
  return { ...fx, told, answer: silence.resolve }
}

describe('an address that never answers', () => {
  test('delays neither another person nor the clock, which fires what is due', async () => {
    const fx = await withSilence()
    for (const person of ['ada', 'bob']) {
      const agent = value(await fx.agents.create(person, { name: 'Taxes' }))
      value(await fx.agents.send(person, agent.id, say('Taxes')))
    }
    await fx.settle()
    fx.clock.advance(5000)
    const round = fx.agents.tick()
    expect(await Promise.race([round, Bun.sleep(500).then(() => 'late')])).not.toBe('late')
    await Bun.sleep(10)
    expect(fx.told).toEqual(['bob@example.org: Taxes asks you'])
    fx.answer()
    await fx.settle()
    expect(fx.told).toHaveLength(3)
    await fx.close()
  })

  test('is tried once at a time, however often the person asks for a test', async () => {
    const fx = await withSilence()
    const again = { ok: false, failure: { _tag: 'TestedJustNow' } } as const
    const first = fx.agents.testNotifications('ada')
    expect(await fx.agents.testNotifications('ada')).toEqual(again)
    fx.answer()
    value(await first)
    // Another process holds to it too.
    expect(await fx.another().testNotifications('ada')).toEqual(again)
    fx.clock.advance(10_000)
    expect(value(await fx.agents.testNotifications('ada'))).toHaveLength(2)
    await fx.close()
  })
})

const device = (name: string) => ({
  channel: 'web-push' as const,
  endpoint: `https://push.example.org/${name}`,
  keys: { p256dh: 'k', auth: 'a' },
  name,
})
const wait = async (n: number) => {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('the browsers of a person', () => {
  test('read who needs them and where, never what was said, and what they saw leaves all of them', async () => {
    const fx = await withBrowsers(() => ask)
    const agent = value(await fx.agents.create('ada', { name: 'Taxes' }))
    value(await fx.agents.send('ada', agent.id, say('My secret garden')))
    await fx.elapse()
    const [first] = fx.read.phone
    expect(fx.read.computer).toEqual(fx.read.phone)
    expect(first?.notification).toMatchObject({
      kind: 'question',
      from: { id: agent.id, name: 'Taxes' },
      title: 'Taxes asks you something',
    })
    expect(first?.waiting).toEqual([first!.notification!.id])
    expect(fx.texts.join()).not.toContain('year')
    expect(value(await fx.agents.waitingNotifications('ada'))).toEqual(first!.waiting)

    value(await fx.agents.markSeen('ada', [{ journal: agent.id, upTo: 99, alone: [] }]))
    await fx.elapse()
    expect(fx.read.phone.slice(1)).toEqual([{ waiting: [] }])
    expect(fx.read.computer.slice(1)).toEqual([{ waiting: [] }])
    expect(value(await fx.agents.waitingNotifications('ada'))).toEqual([])
    await fx.close()
  })

  test('are told last what waits last, however slow the first message is', async () => {
    const fx = await withBrowsers(() => ask)
    for (const name of ['One', 'Two']) {
      const agent = value(await fx.agents.create('ada', { name }))
      value(await fx.agents.send('ada', agent.id, say('Taxes')))
    }
    await fx.settle()
    fx.clock.advance(5000)
    fx.slowly(100)
    await Promise.all([fx.agents.tick(), fx.agents.tick()])
    await fx.settle()
    // A message that came after another and knew less would have the newer notification leave.
    const [first, last] = fx.read.phone.map(({ waiting }) => waiting)
    expect(fx.read.phone.map(({ notification }) => notification?.kind)).toEqual([
      'question',
      'question',
    ])
    expect(last).toEqual(expect.arrayContaining(first!))
    expect(last).toHaveLength(2)
    await fx.close()
  })

  test('are asked to take notifications back a few times a day at most', async () => {
    const fx = await withBrowsers(() => ask)
    for (let n = 0; n < 6; n++) {
      const agent = value(await fx.agents.create('ada', { name: `Taxes ${n}` }))
      value(await fx.agents.send('ada', agent.id, say('Go')))
      await fx.elapse()
      value(await fx.agents.markSeen('ada', [{ journal: agent.id, upTo: 99, alone: [] }]))
      await fx.elapse()
    }
    const silent = () => fx.read.phone.filter(({ notification }) => notification === undefined)
    expect(silent()).toHaveLength(4)
    fx.clock.advance(24 * HOUR)
    const agent = value(await fx.agents.create('ada', { name: 'Tomorrow' }))
    value(await fx.agents.send('ada', agent.id, say('Go')))
    await fx.elapse()
    value(await fx.agents.markSeen('ada', [{ journal: agent.id, upTo: 99, alone: [] }]))
    await fx.elapse()
    expect(silent()).toHaveLength(5)
    await fx.close()
  })

  test('reach the computers of the person alone, and leave them as often as they are seen', async () => {
    const links = inProcessLinks()
    const read: Told[] = []
    const machines = new Map(
      ['laptop', 'theirs'].map((id) => [id, id === 'laptop' ? 'ada' : 'eve']),
    )
    for (const [machineId, owner] of machines)
      links.attach({
        machineId,
        owner,
        call: async (_tool, input) => {
          read.push(input as Told)
          return { content: [] }
        },
        forward: async () => ({ ok: false, failure: { _tag: 'ConnectionLost', cause: 'none' } }),
        pushLocalServers: () => undefined,
        close: () => undefined,
      })
    const channel = computerChannel({
      links,
      machines: {
        machine: async (id) => ok({ id, owner: machines.get(id) } as Machine),
      },
    })
    const fx = await agentsFixture({ script: () => ask, channels: [channel] })
    await fx.store.setNotificationSettings('ada', { targets: [], quietHours: null })
    const add = (endpoint: string) =>
      fx.agents.addNotificationDevice('ada', { channel: 'computer', endpoint, name: endpoint })
    expect(await add('theirs')).toMatchObject({ ok: false, failure: { _tag: 'NotOffered' } })
    value(await add('laptop'))
    for (let n = 0; n < 6; n++) {
      const agent = value(await fx.agents.create('ada', { name: `Taxes ${n}` }))
      value(await fx.agents.send('ada', agent.id, say('Go')))
      await fx.elapse()
      value(await fx.agents.markSeen('ada', [{ journal: agent.id, upTo: 99, alone: [] }]))
      await fx.elapse()
    }
    // A browser would have shown some of its own past a few of them a day.
    expect(read.filter(({ notification }) => notification === undefined)).toHaveLength(6)
    expect(read[0]?.notification).toMatchObject({ title: 'Taxes 0 asks you something' })
    await fx.close()
  })

  test('are turned off and on, tried, removed, and leave by themselves once they are gone', async () => {
    const fx = await withBrowsers(() => ask)
    const phone = 'https://push.example.org/phone'
    const devices = async () =>
      value(await fx.agents.notificationSettings('ada')).targets.map((it) =>
        it.channel === 'web-push' ? [it.name, it.off] : [],
      )
    value(await fx.agents.turnNotificationDevice('ada', phone, false))
    // The settings as the interface sends them back, without what they do not show.
    const given = value(await fx.agents.notificationSettings('ada')).targets.flatMap((it) =>
      it.channel === 'web-push'
        ? [{ channel: it.channel, endpoint: it.endpoint, minimum: 'normal' as const }]
        : [],
    )
    const unknown = { ...given[0]!, endpoint: 'https://push.example.org/other' }
    // One left out stays, since nobody but that browser could put it back.
    const settings = { targets: [given[0]!, unknown], quietHours: null }
    value(await fx.agents.setNotificationSettings('ada', settings, String))
    expect(await devices()).toEqual([
      ['the phone', true],
      ['the computer', false],
    ])
    expect(value(await fx.agents.testNotifications('ada'))).toMatchObject([
      { target: { name: 'the computer' }, taken: true },
    ])
    expect(fx.read.phone).toEqual([])
    expect(fx.read.computer).toMatchObject([{ notification: { kind: 'test' } }])
    value(await fx.agents.turnNotificationDevice('ada', phone, true))
    fx.clock.advance(10_000)
    fx.end('phone')
    expect(value(await fx.agents.testNotifications('ada')).map(({ taken }) => taken)).toEqual([
      false,
      true,
    ])
    expect(await devices()).toEqual([['the computer', false]])
    expect(await fx.agents.turnNotificationDevice('ada', phone, true)).toEqual({
      ok: false,
      failure: { _tag: 'UnknownDevice' },
    })
    value(await fx.agents.removeNotificationDevice('ada', 'https://push.example.org/computer'))
    expect(await devices()).toEqual([])
    await fx.close()
  })

  test('are not turned on by an access that ended meanwhile, nor put back over their removal', async () => {
    const fx = await withBrowsers(() => ask)
    const names = async () =>
      value(await fx.agents.notificationSettings('ada')).targets.map((it) =>
        isDevice(it) ? it.name : it.channel === 'ntfy' ? it.topic : it.address,
      )
    const [holds, ended] = [async () => ok(true), async () => ok(false)]
    const refused = { ok: false, failure: { _tag: 'Unauthenticated' } }
    const before = await names()
    value(await fx.agents.addNotificationDevice('ada', device('tablet'), holds))
    expect(await names()).toEqual([...before, 'tablet'])
    expect(await fx.agents.addNotificationDevice('ada', device('thief'), ended)).toMatchObject(
      refused,
    )
    expect(await names()).toEqual([...before, 'tablet'])
    // Everything goes while a browser turns itself on, before or after it.
    for (let step = 0; step < 12; step++) {
      let over = false
      await Promise.all([
        wait(6).then(async () => {
          over = true
          value(await fx.agents.removeNotificationPlaces('ada', () => true))
        }),
        wait(step).then(() =>
          fx.agents.addNotificationDevice('ada', device('thief'), async () => ok(!over)),
        ),
        wait(step).then(() =>
          fx.agents.turnNotificationDevice('ada', device('tablet').endpoint, true),
        ),
      ])
      expect(await names()).toEqual([])
    }
    await fx.close()
  })

  test('are not asked for a message that shows nothing where that ends the subscription', async () => {
    const posted: string[] = []
    const outward = (async (url: string) => {
      posted.push(url)
      return new Response(null, { status: 201 })
    }) as unknown as typeof fetch
    const push = notificationChannels({
      now: () => new Date(),
      secrets: await secretsOf(),
      outward,
    })
    const channel = push.find((it) => it.channel === 'web-push')!
    const { p256dh, auth } = await subscription()
    const safari = {
      channel: 'web-push' as const,
      endpoint: 'https://web.push.apple.com/abc',
      keys: { p256dh, auth },
      minimum: 'low' as const,
      name: 'Safari',
      off: false,
      addedAt: '',
    }
    expect(await channel.takeBack!(safari, [])).toEqual({ ok: true, value: false })
    expect(posted).toEqual([])
  })
})

describe('the key of the notifications', () => {
  test('is made once, however many processes need it at once, on SQLite and Postgres', async () => {
    const masterKey = rawMasterKey(async () => [new Uint8Array(32).fill(7)])
    for (const store of [
      sqliteSecretStore((await databases.sqlite()).db),
      postgresSecretStore((await databases.postgres()).db),
    ]) {
      const secrets = createSecrets({ store, masterKey, now: () => new Date() })
      const made = await Promise.all(Array.from({ length: 4 }, () => webPushKeys(secrets)()))
      expect(new Set(made.map((it) => value(it).publicKey)).size).toBe(1)
      expect(value(await webPushKeys(secrets)())).toEqual(value(made[0]!))
    }
  })

  test('is made again when no master key opens it any more', async () => {
    const store = sqliteSecretStore((await databases.sqlite()).db)
    const under = (byte: number) => {
      const masterKey = rawMasterKey(async () => [new Uint8Array(32).fill(byte)])
      return webPushKeys(createSecrets({ store, masterKey, now: () => new Date() }))
    }
    const first = value(await under(1)())
    const second = value(await under(2)())
    expect(second.publicKey).not.toBe(first.publicKey)
    expect(value(await under(2)())).toEqual(second)
  })

  test('is offered only where Wica keeps secrets', async () => {
    const names = (secrets: Awaited<ReturnType<typeof secretsOf>> | null) =>
      notificationChannels({ now: () => new Date(), secrets }).map(({ channel }) => channel)
    expect(names(null)).toEqual(['ntfy'])
    expect(names(await secretsOf())).toEqual(['ntfy', 'web-push'])
  })
})

// The Durable Object of the conformance suite takes no function, and runs the same adapter.
for (const [name, open] of [
  ['SQLite', async () => ({ storage: sqliteAgentsStorage, ...(await peopled.sqlite()) })],
  ['Postgres', async () => ({ storage: postgresAgentsStorage, ...(await peopled.postgres()) })],
] as const)
  test(`changes of the places that come at once are each kept, on ${name}`, async () => {
    const { storage, db, close } = await open()
    const { store } = (storage as (db: unknown) => ReturnType<typeof sqliteAgentsStorage>)(db)(
      async () => undefined,
    )
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        store.setNotificationSettings('bob', (now) => ({
          ...now,
          targets: [
            ...now.targets,
            { channel: 'email', address: `b${i}@example.org`, minimum: 'low' },
          ],
        })),
      ),
    )
    expect(value(await store.notificationSettings('bob')).targets).toHaveLength(8)
    await close()
  })
