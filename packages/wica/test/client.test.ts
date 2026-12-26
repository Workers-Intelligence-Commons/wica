// The published client against a real server in single-person mode (ADR 0008): a change to the API
// that the client does not follow fails here.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import {
  createWicaClient,
  indexStream,
  type WicaClient,
  type ItemRow,
  type NewAgentBody,
  type TimerRow,
} from '@workers-intelligence-commons/wica-client'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

/** Waits until `check` holds, looking every few milliseconds. */
async function until(check: () => boolean, ms = 3000) {
  const end = performance.now() + ms
  while (!check()) {
    if (performance.now() > end) throw new Error('timed out')
    await Bun.sleep(5)
  }
}

/** The journal a conversation names once a rewrite of it ran. */
async function rewrittenJournal(conversationId: string): Promise<string> {
  let journal = conversationId
  for (let tries = 0; journal === conversationId && tries < 300; tries++) {
    await Bun.sleep(10)
    journal = value(await client.conversationInfo(conversationId)).journal
  }
  return journal
}

/** The entries of the person's index, as a client that reads it whole gets them. */
const indexed = async () => {
  const read = value(await client.read(indexStream('local'), null))
  return read.kind === 'reload' ? read.entries : []
}

/** The names of the person's secrets, as Wica stores them. */
const secretNames = async () => {
  const listed = await wica.ports.secrets.list({ kind: 'person', personId: 'local' })
  return listed.ok ? listed.value.map((s) => s.ref.name) : null
}

const textOf = (row: ItemRow) => {
  const { item } = row
  if (item.kind === 'text') return `assistant: ${item.text}`
  if (item.kind === 'message')
    return `person: ${item.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}`
  return null
}

let wica: RunningWica
let client: WicaClient

beforeAll(async () => {
  wica = await startSinglePersonWica(
    (request) => {
      const last = request.view.at(-1)
      const said = last && 'parts' in last ? last.parts.map((p) => ('text' in p ? p.text : '')) : []
      return reply(`You said: ${said.join('')}`)
    },
    { secrets: true },
  )
  const cookie = await wica.launch()
  client = createWicaClient({
    url: wica.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
    webSocket: (url) => new WebSocket(url, { headers: { cookie } } as never),
    follower: { heartbeatMs: 200 },
  })
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

describe('the client against a single-person instance', () => {
  test('acts as the single person', async () => {
    expect(value(await client.session())).toEqual({
      kind: 'person',
      personId: 'local',
      name: 'Ada',
    })
  })

  test('creates an agent, which the agents collection shows live', async () => {
    const agents = client.agents('local')
    await agents.preload()
    const created = value(await client.createAgent({ name: 'Paperwork' }))
    expect(created).toMatchObject({ name: 'Paperwork', kind: 'agent', stopped: false })
    await until(() => agents.has(created.id))
    expect(agents.get(created.id)).toMatchObject({ id: created.id, name: 'Paperwork' })

    const renamed = value(await client.updateAgent(created.id, { name: 'Taxes', stopped: true }))
    expect(renamed).toMatchObject({ name: 'Taxes', stopped: true })
    await until(() => agents.get(created.id)?.name === 'Taxes')
    value(await client.updateAgent(created.id, { stopped: false }))
    expect(value(await client.listAgents()).agents.map((a) => a.id)).toContain(created.id)
  })

  test('sends a message and follows the conversation as the agent answers', async () => {
    const agent = value(await client.createAgent({ name: 'Echo' }))
    const conversation = client.conversation(agent.id)
    await conversation.preload()
    value(await client.send(agent.id, { parts: [{ type: 'text', text: 'Hello' }] }))
    const said = () =>
      conversation.toArray
        .toSorted((a, b) => a.seq - b.seq)
        .map(textOf)
        .filter((t) => t !== null)
    await until(() => said().length === 2)
    expect(said()).toEqual(['person: Hello', 'assistant: You said: Hello'])
    expect(client.conversationStream(agent.id).status()).toBe('live')

    // The same conversation, read over HTTP from a position.
    const all = value(await client.read(`conversation:${agent.id}`, null))
    expect(all.kind).toBe('reload')
    const later = value(await client.read(`conversation:${agent.id}`, all.head))
    expect(later).toEqual({ kind: 'changes', head: all.head, changes: [] })
  })

  test('delivers a message once when its answer was lost and the client sent it again', async () => {
    const cookie = await wica.launch()
    let lost = 0
    const flaky = createWicaClient({
      url: wica.url,
      fetch: async (request) => {
        request.headers.set('cookie', cookie)
        const answer = await fetch(request)
        // Wica took the first message, but its answer never reached the client.
        if (request.url.endsWith('/messages') && lost++ === 0) throw new TypeError('network lost')
        return answer
      },
    })
    const agent = value(await flaky.createAgent({ name: 'Once' }))
    const sent = value(await flaky.send(agent.id, { parts: [{ type: 'text', text: 'Hi' }] }))
    expect(lost).toBe(2)
    await wica.settle()
    const read = value(await client.read(`conversation:${agent.id}`, null))
    if (read.kind !== 'reload') throw new Error('no reload')
    const messages = read.entries
      .map((e) => (e.value as unknown as ItemRow).item)
      .filter((item) => item.kind === 'message')
    expect(messages).toHaveLength(1)
    expect(messages[0]?.meta).toMatchObject({ wake: { kind: 'person', actionId: sent.id } })
  })

  test('sets timers, notes and settings', async () => {
    const agent = value(await client.createAgent({ name: 'Reminders' }))
    const timer = value(await client.setTimer(agent.id, { note: 'Check the mail', inMinutes: 60 }))
    expect(timer).toMatchObject({ note: 'Check the mail', setBy: 'person', everyMs: null })
    expect(value(await client.timers(agent.id)).timers.map((t) => t.id)).toEqual([timer.id])
    // It moves, goes, and comes back; the person's index says each time what is planned.
    const planned = async () =>
      (await indexed())
        .filter(({ key }) => key === `timer:${agent.id}/${timer.id}`)
        .map((entry) => (entry.value as unknown as TimerRow).nextAt)
    expect(await planned()).toEqual([timer.nextAt])
    const at = new Date(Date.parse(timer.nextAt) + 3_600_000).toISOString()
    expect(
      value(await client.postponeTimer(agent.id, timer.id, { from: timer.nextAt, at })),
    ).toEqual({
      id: timer.id,
      nextAt: at,
    })
    expect(await planned()).toEqual([at])
    expect(value(await client.cancelTimer(agent.id, timer.id))).toEqual({ cancelled: true })
    expect(await planned()).toEqual([])
    expect(
      await client.postponeTimer(agent.id, timer.id, { from: timer.nextAt, at }),
    ).toMatchObject({
      ok: false,
      failure: { _tag: 'InvalidTimer' },
    })
    expect(value(await client.restoreTimer(agent.id, timer.id))).toEqual({
      id: timer.id,
      nextAt: at,
    })
    expect(await planned()).toEqual([at])
    expect(await client.restoreTimer(agent.id, timer.id)).toMatchObject({
      ok: false,
      failure: { _tag: 'InvalidTimer' },
    })
    const daily = value(
      await client.setTimer(agent.id, { note: 'Read the news', inMinutes: 60, everyMinutes: 1440 }),
    )
    // One time of what repeats moves alone, as far as the one after it and no further.
    const first = Date.parse(daily.nextAt)
    const hours = (count: number) => new Date(first + count * 3_600_000).toISOString()
    value(await client.postponeTimer(agent.id, daily.id, { from: hours(0), at: hours(5) }))
    value(await client.postponeTimer(agent.id, daily.id, { from: hours(5), at: hours(24) }))
    const [moved] = value(await client.timers(agent.id)).timers.filter((t) => t.id === daily.id)
    expect(moved).toMatchObject({ nextAt: hours(24), movedFrom: hours(0), everyMs: 86_400_000 })
    for (const [from, to, _tag] of [
      [24, 25, 'InvalidTimer'],
      [5, 6, 'TimerMoved'],
    ] as const)
      expect(
        await client.postponeTimer(agent.id, daily.id, { from: hours(from), at: hours(to) }),
      ).toMatchObject({ ok: false, failure: { _tag } })

    const general = `agent/${agent.id}/general.md`
    value(await client.writeNote(general, 'Ada prefers mornings.'))
    expect(value(await client.note(general))).toMatchObject({
      path: general,
      text: 'Ada prefers mornings.',
      version: 1,
    })
    expect(value(await client.notes(`agent/${agent.id}/`)).notes?.map((n) => n.path)).toEqual([
      general,
    ])

    const settings = {
      targets: [
        { channel: 'email' as const, address: 'ada@example.org', minimum: 'high' as const },
      ],
      quietHours: null,
    }
    value(await client.setNotificationSettings(settings))
    expect(value(await client.notificationSettings())).toEqual(settings)
    // Wica refuses a channel it does not send on, and says which it does.
    expect(value(await client.notificationChannels())).toEqual({ channels: ['email'] })
    const ntfy = {
      channel: 'ntfy' as const,
      server: 'https://ntfy.sh',
      topic: 'ada',
      minimum: 'low' as const,
    }
    expect(
      await client.setNotificationSettings({ targets: [ntfy], quietHours: null }),
    ).toMatchObject({
      ok: false,
      failure: { _tag: 'NotOffered' },
    })
    expect(value(await client.notificationSettings())).toEqual(settings)
    value(await client.setPermissionRules([{ tool: 'notion__*', answer: 'allow' }]))
    expect(value(await client.permissionRules()).rules).toEqual([
      { tool: 'notion__*', answer: 'allow' },
    ])

    const hook = value(await client.newWebhook(agent.id))
    expect(hook.url).toBe(`${wica.url}/agents/hooks/${hook.token}`)
  })

  test('starts and finds a conversation without agent, then gives it an agent', async () => {
    const conversations = client.conversations('local')
    const agents = client.agents('local')
    await Promise.all([conversations.preload(), agents.preload()])
    const started = value(await client.startConversation('Weekend train times'))
    expect(started).toMatchObject({ agent: null, title: 'Weekend train times' })
    await until(() => conversations.has(started.id))
    expect(value(await client.searchConversations('train')).conversations.map((t) => t.id)).toEqual(
      [started.id],
    )
    const given = value(await client.giveAgent(started.id, { name: 'Travel' }))
    expect(given).toMatchObject({ kind: 'agent', name: 'Travel' })
    // The agent has its own conversation; the one it came from stays.
    await until(() => agents.has(given.id) && conversations.has(started.id))
    expect(value(await client.giveAgent(started.id, { name: 'Travel' })).id).toBe(given.id)
    expect(await client.giveAgent(given.id, { name: 'Travel' })).toEqual({
      ok: false,
      failure: { _tag: 'HasAgent' },
    })
  })

  test('refuses instructions from the person, because Wica writes them (ADR 0035)', async () => {
    const refused = { ok: false, failure: { _tag: 'InvalidRequest' } } as const
    const told = { name: 'Told', instructions: 'Answer in verse.' } as NewAgentBody
    expect(await client.createAgent(told)).toEqual(refused)
    const started = value(await client.startConversation('Poems'))
    expect(await client.giveAgent(started.id, told)).toEqual(refused)
    expect(value(await client.listAgents()).agents.map((a) => a.name)).not.toContain('Told')
    const made = value(await client.createAgent({ name: 'Told' }))
    expect(made.instructions).toBe('')
  })

  test('a conversation started from its first message takes its title from it', async () => {
    const started = value(await client.startConversation())
    expect(started.title).toBe('')
    const said = '  Which   trains run to Lyon\non Sunday morning, and which of them stop at Dijon?'
    value(await client.send(started.id, { parts: [{ type: 'text', text: said }] }))
    const titled = value(await client.conversationInfo(started.id))
    expect(titled.title).toBe('Which trains run to Lyon on Sunday morning, and which of th…')
    expect(titled.title).toHaveLength(60)
    value(await client.send(started.id, { parts: [{ type: 'text', text: 'And back?' }] }))
    expect(value(await client.conversationInfo(started.id)).title).toBe(titled.title)
    expect(value(await client.searchConversations('Lyon')).conversations.map((t) => t.id)).toEqual([
      started.id,
    ])
  })

  test('edits an earlier message in place: the conversation goes on from it in a new journal', async () => {
    const started = value(await client.startConversation('Greetings'))
    expect(started.journal).toBe(started.id)
    value(await client.send(started.id, { parts: [{ type: 'text', text: 'Hello' }] }))
    const original = client.conversation(started.journal)
    await original.preload()
    await until(() => original.size === 3)
    const message = original.toArray.find((row) => row.item.kind === 'message')
    const edited = value(
      await client.edit(started.id, {
        itemId: message?.id ?? '',
        parts: [{ type: 'text', text: 'Good morning' }],
      }),
    )
    expect(edited).toMatchObject({ id: started.id, agent: null, title: 'Greetings' })
    // The rewrite runs after the answer: the conversation then names its new journal.
    const journal = await rewrittenJournal(started.id)
    expect(journal).toBe(`${started.id}~1`)
    const rewritten = client.conversation(journal)
    await rewritten.preload()
    const said = () =>
      rewritten.toArray
        .toSorted((a, b) => a.seq - b.seq)
        .map(textOf)
        .filter((t) => t !== null)
    await until(() => said().length === 2)
    expect(said()).toEqual(['person: Good morning', 'assistant: You said: Good morning'])
    // The earlier journal stays as it was.
    expect(original.size).toBe(3)
    expect(
      await client.edit(started.id, { itemId: 'nothing', parts: [{ type: 'text', text: 'x' }] }),
    ).toEqual({ ok: false, failure: { _tag: 'UnknownMessage' } })
  })

  test('makes a reply again in place, from the message it answers', async () => {
    const started = value(await client.startConversation('Again'))
    value(await client.send(started.id, { parts: [{ type: 'text', text: 'Hello' }] }))
    const original = client.conversation(started.journal)
    await original.preload()
    await until(() => original.size === 3)
    const answer = original.toArray.find((row) => row.item.kind === 'text')
    const again = value(await client.regenerate(started.id, { itemId: answer?.id ?? '' }))
    expect(again.id).toBe(started.id)
    const rewritten = client.conversation(await rewrittenJournal(started.id))
    await rewritten.preload()
    const said = () =>
      rewritten.toArray
        .toSorted((a, b) => a.seq - b.seq)
        .map(textOf)
        .filter((t) => t !== null)
    await until(() => said().length === 2)
    expect(said()).toEqual(['person: Hello', 'assistant: You said: Hello'])
    expect(original.size).toBe(3)
  })

  test('tells refusals apart by their tag', async () => {
    expect(await client.agent('nobody')).toEqual({
      ok: false,
      failure: { _tag: 'UnknownConversation' },
    })
    const agent = value(await client.createAgent({ name: 'Strict' }))
    expect(await client.send(agent.id, { parts: [] })).toMatchObject({
      ok: false,
      failure: { _tag: 'InvalidRequest' },
    })
    const started = value(await client.startConversation('Without agent'))
    expect(await client.timers(started.id)).toEqual({ ok: false, failure: { _tag: 'NotAnAgent' } })
    expect(await client.agent(started.id)).toEqual({ ok: false, failure: { _tag: 'NotAnAgent' } })
    expect(await client.read('index:someone-else', null)).toEqual({
      ok: false,
      failure: { _tag: 'Forbidden' },
    })
    const stranger = createWicaClient({ url: wica.url })
    expect(await stranger.listAgents()).toEqual({
      ok: false,
      failure: { _tag: 'Unauthenticated' },
    })
    const offline = createWicaClient({ url: 'http://127.0.0.1:1' })
    const failed = await offline.listAgents()
    expect(failed.ok ? null : failed.failure._tag).toBe('NetworkFailed')
  })

  test("refuses an agent's name the person already uses, and asks a new one when restoring into it", async () => {
    const first = value(await client.createAgent({ name: 'Bookkeeper' }))
    const refused = {
      ok: false,
      failure: {
        _tag: 'NameTaken',
        reason: 'You already have an agent named "bookkeeper".',
      },
    } as const
    expect(await client.createAgent({ name: ' bookkeeper ' })).toEqual(refused)
    value(await client.trash(first.id))
    const second = value(await client.createAgent({ name: 'bookkeeper' }))
    expect(await client.restore(first.id)).toMatchObject({
      ok: false,
      failure: { _tag: 'NameTaken' },
    })
    expect(value(await client.restore(first.id, { name: 'Old bookkeeper' }))).toMatchObject({
      title: 'Old bookkeeper',
      deletedAt: null,
    })
    expect(await client.updateAgent(second.id, { name: 'OLD BOOKKEEPER' })).toMatchObject({
      ok: false,
      failure: { _tag: 'NameTaken' },
    })
  })

  test("sets an agent's Connectors, and reads only the journals a conversation holds", async () => {
    const agent = value(await client.createAgent({ name: 'Connected', connectors: ['k1'] }))
    expect(agent).toMatchObject({ connectors: ['k1'], journal: agent.id })
    const changed = value(await client.setAgentGrants(agent.id, { connectors: ['k1', 'k2'] }))
    expect(changed.connectors).toEqual(['k1', 'k2'])
    expect(value(await client.read(`conversation:${agent.id}`, null)).head).toBe(0)
    expect(await client.read(`conversation:${agent.id}~1`, null)).toEqual({
      ok: false,
      failure: { _tag: 'Forbidden' },
    })
  })

  test('connects a known server from the catalog and gives it a second account', async () => {
    const { entries } = value(await client.connectorCatalog())
    const github = entries.find((entry) => entry.id === 'github')
    expect(github?.signIn).toContain('key')
    const added = value(await client.addConnector({ catalogId: 'github' }))
    expect(added).toMatchObject({ name: 'github', catalogId: 'github', url: github?.url })
    expect(added.accounts.map((a) => a.label)).toEqual(['github'])
    const [home] = added.accounts
    if (!home) throw new Error('no account')
    const keyed = value(await client.setConnectorKey(added.id, home.id, { value: 'ghp_home' }))
    expect(keyed.accounts[0]).toMatchObject({ auth: 'key', status: 'ready' })
    const two = value(await client.addConnectorAccount(added.id, { label: 'github-work' }))
    const work = two.accounts[1]
    if (!work) throw new Error('no second account')
    expect(work).toMatchObject({ label: 'github-work', status: 'sign-in' })
    const renamed = value(
      await client.updateConnectorAccount(added.id, work.id, { label: 'github-job' }),
    )
    expect(renamed.accounts.map((a) => a.label)).toEqual(['github', 'github-job'])
    expect(await client.removeConnectorAccount(added.id, 'nope')).toEqual({
      ok: false,
      failure: { _tag: 'UnknownAccount' },
    })
    const one = value(await client.removeConnectorAccount(added.id, work.id))
    expect(one.accounts.map((a) => a.id)).toEqual([home.id])
    expect(await client.removeConnectorAccount(added.id, home.id)).toEqual({
      ok: false,
      failure: { _tag: 'LastAccount' },
    })
    expect(JSON.stringify(value(await client.connectors()))).not.toContain('ghp_home')
    expect(await secretNames()).toEqual([`connector:${home.id}`])
    value(await client.removeConnector(added.id))
    expect(value(await client.connectors()).connectors).toEqual([])
    // The key went with the Connector.
    expect(await secretNames()).toEqual([])
  })

  test('administers organizations, their members and the instance admins', async () => {
    // The one person of a local Wica administers it (ADR 0040); here they start as one who does not.
    await wica.ports.orgs.forgetInstanceAdmin('local')
    expect(await client.organizations()).toMatchObject({
      ok: false,
      failure: { _tag: 'Forbidden' },
    })
    await wica.ports.orgs.setInstanceAdmin('local', true)
    value(await client.createOrganization({ id: 'acme', name: 'Acme' }))
    expect(value(await client.organizations()).organizations.map((o) => o.id)).toEqual(['acme'])
    await wica.ports.auth.people.create({ id: 'bob', name: 'Bob', at: new Date() })
    await wica.ports.auth.people.createWithIdentity(
      { id: 'cy', name: 'Cy', at: new Date() },
      { provider: 'accounts', subject: 'cy' },
    )
    await wica.ports.auth.people.setEmail(
      { provider: 'accounts', subject: 'cy' },
      'cy@acme.example',
    )
    value(await client.setMember('acme', 'bob', 'viewer'))
    const me = value(await client.me())
    expect(value(await client.organization('acme')).members).toEqual([
      { personId: 'bob', name: 'Bob', role: 'viewer', until: null },
      { personId: 'local', name: me.name, role: 'owner', until: null },
    ])
    expect(value(await client.organizationCandidates('acme')).candidates).toEqual([
      { id: 'cy', name: 'Cy' },
    ])
    expect(
      value(await client.addMember('acme', { email: 'CY@acme.example', role: 'member' })),
    ).toEqual({ personId: 'cy', name: 'Cy', role: 'member', until: null })
    expect(
      await client.addMember('acme', { email: 'nobody@acme.example', role: 'member' }),
    ).toEqual({ ok: false, failure: { _tag: 'UnknownPerson' } })
    value(await client.removeMember('acme', 'cy'))
    value(await client.removeMember('acme', 'bob'))
    expect(value(await client.organization('acme')).members).toEqual([
      { personId: 'local', name: me.name, role: 'owner', until: null },
    ])
    // The last owner cannot leave; the limits read back what was set, and nothing is spent yet.
    expect(await client.leaveOrganization('acme')).toMatchObject({
      ok: false,
      failure: { _tag: 'LastOwner' },
    })
    value(await client.setOrganizationCap('acme', { kind: 'amount', amount: 50 }))
    value(await client.setMemberCap('acme', 'local', { kind: 'share', share: 0.5 }))
    const limits = value(await client.organizationLimits('acme'))
    expect(limits.organization).toEqual({
      cap: { kind: 'amount', amount: 50 },
      limit: 50,
      spent: 0,
    })
    expect(limits.members).toEqual([
      { personId: 'local', name: me.name, cap: { kind: 'share', share: 0.5 }, limit: 25, spent: 0 },
    ])
    value(await client.setInstanceCap({ kind: 'amount', amount: 500 }))
    expect(value(await client.instanceLimits()).instance).toEqual({
      cap: { kind: 'amount', amount: 500 },
      limit: 500,
      spent: 0,
    })
    value(await client.setInstanceCap(null))
    value(await client.setInstanceAdmin('olga', true))
    expect(value(await client.instanceAdmins()).admins).toContain('olga')
    value(await client.setInstanceAdmin('olga', false))
    expect(value(await client.instanceAdmins()).admins).not.toContain('olga')
    // The last administrator stays: the instance keeps one.
    expect(await client.setInstanceAdmin('local', false)).toMatchObject({
      ok: false,
      failure: { _tag: 'LastAdministrator' },
    })
  })

  test('shows no contributor setting on a self-hosted instance', async () => {
    expect(value(await client.contributor())).toEqual({ shown: false })
    expect(await client.setContributor({ on: false })).toEqual({
      ok: false,
      failure: { _tag: 'NotOffered' },
    })
  })
})

describe('the client against the official instance', () => {
  const contribution = { id: 'contributor', version: '2', title: 'Contribute', body: 'CC0.' }
  const terms = { id: 'terms', version: '3', title: 'Terms', body: 'Be kind.' }
  let official: RunningWica
  let person: WicaClient

  beforeAll(async () => {
    official = await startSinglePersonWica(() => reply('ok'), {
      instance: { kind: 'official', texts: [terms], contribution },
    })
    const cookie = await official.launch()
    person = createWicaClient({
      url: official.url,
      fetch: (request) => {
        request.headers.set('cookie', cookie)
        return fetch(request)
      },
    })
  })

  afterAll(async () => {
    await official.stop()
  })

  test('turns contributing on with the text read, and off again', async () => {
    expect(value(await person.contributor())).toEqual({
      shown: true,
      on: false,
      text: contribution,
    })
    expect(await person.setContributor({ on: true, version: '1' })).toEqual({
      ok: false,
      failure: { _tag: 'OutdatedVersion', reason: 'The text changed: read it again.' },
    })
    value(await person.setContributor({ on: true, version: '2' }))
    expect(value(await person.contributor())).toMatchObject({ shown: true, on: true })
    value(await person.setContributor({ on: false }))
    expect(value(await person.contributor())).toMatchObject({ shown: true, on: false })
  })

  test("asks for the association's texts until the person accepts them", async () => {
    expect(value(await person.pendingConsents())).toEqual({ texts: [terms] })
    expect(await person.acceptConsent('terms', { version: '2' })).toMatchObject({
      ok: false,
      failure: { _tag: 'OutdatedVersion' },
    })
    value(await person.acceptConsent('terms', { version: '3' }))
    expect(value(await person.pendingConsents())).toEqual({ texts: [] })
  })

  test('gives a conversation to the commons only while the person contributes', async () => {
    const agent = value(await person.createAgent({ name: 'Writer' }))
    expect(await person.contribute(agent.id)).toMatchObject({
      ok: false,
      failure: { _tag: 'Forbidden' },
    })
    value(await person.setContributor({ on: true, version: '2' }))
    const mark = value(await person.contribute(agent.id))
    expect(mark).toMatchObject({ conversationId: agent.id, version: '2' })
    value(await person.setContributor({ on: false }))
    // The first mark stays: a dedication to the commons is not taken back.
    expect(value(await person.contribution(agent.id))).toEqual(mark)
    expect(await person.contribute('someone-elses')).toMatchObject({
      ok: false,
      failure: { _tag: 'UnknownConversation' },
    })
  })
})
