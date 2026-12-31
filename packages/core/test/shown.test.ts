// What leaves Wica of a call that holds secrets (ADR 0013, ADR 0060), against a real server: every
// way a browser, a program or an agent reads a conversation gets it without the secrets Wica stores
// and the fields its tool declares secret, and the person who has to judge a call gets it whole when
// they ask, as long as it waits for them. Wica guesses nothing: what it does not hold, or holds for
// someone else, passes as it was written.

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { type ToolSpec, toolsFromPromise } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { fileOfUri } from '@workers-intelligence-commons/wica-client/api'
import {
  createWicaClient,
  HIDDEN,
  indexStream,
  type Item,
} from '@workers-intelligence-commons/wica-client'
import { shownLog } from '../src/agents/shown.ts'
import { asPerson } from '../src/authz/port.ts'
import { fail } from '../src/result.ts'
import type { Secrets } from '../src/secrets/port.ts'
import { whole } from './fixtures/whole-wica.ts'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'
import { accountIn } from './fixtures/unzip.ts'

/** A Connector's token Wica stores for the person. */
const STORED = 'door-token-5c1d9e7a1f'
/** An OAuth access token Wica stores for the person. */
const ACCESS = 'door-access-9b8a7c6d5e'
/** A value the tool declares secret, which Wica does not store. */
const DECLARED = 'code-given-31415926'
/** Secrets Wica stores for another person and for an organization the person is not in. */
const BOB = 'bob-token-2718281828'
const ORG = 'beta-token-1123581321'
/** Values that look like keys and passwords, which Wica does not hold. */
const LOOKALIKE = 'ghp_abcdefghijklmnopqrstuvwxyz0123 PGPASSWORD=hunter2-very-secret-pw'

const door: ToolSpec = {
  name: 'door__open',
  description: 'Opens a door.',
  inputSchema: {
    type: 'object',
    properties: {
      door: { type: 'string' },
      key: { type: 'string' },
      code: { type: 'string', writeOnly: true },
      note: { type: 'string' },
    },
  },
  modes: ['awaited'],
}

/** `text` as a file's bytes in base 64. */
const bytes = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))
const PICTURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe]
const picture = btoa(String.fromCharCode(...PICTURE, ...new TextEncoder().encode(STORED), 0xff))

/** The door's tool: what it is sent holds the token, and so do its answer and its two files. */
const doorTools = () =>
  toolsFromPromise({
    list: () => [door],
    run: async () => ({
      type: 'done',
      output: [
        {
          type: 'text',
          text: `opened with ${STORED}\nthen ${ACCESS}\nalso ${LOOKALIKE} ${BOB} ${ORG}`,
        },
        {
          type: 'file',
          uri: `data:application/octet-stream;base64,${bytes(`API_URL=https://example.org\nKEY=${STORED}\n`)}`,
          mediaType: 'application/octet-stream',
          sha256: 'x',
        },
        {
          type: 'file',
          uri: `data:image/png;base64,${picture}`,
          mediaType: 'image/png',
          sha256: 'y',
        },
      ],
    }),
  })

const opening = (callId: string, more = '') =>
  callTool(callId, door.name, {
    door: 'shed',
    key: STORED,
    code: DECLARED,
    note: `${LOOKALIKE} ${BOB} ${ORG}${more}`,
  })

/** Stores the person's secrets, and those of others that must never hide anything of theirs. */
async function keep(secrets: Secrets, person: string) {
  const write = async (...args: Parameters<Secrets['write']>) => {
    const written = await secrets.write(...args)
    if (!written.ok) throw new Error(JSON.stringify(written.failure))
  }
  const own = { kind: 'person', personId: person } as const
  await write({ owner: own, name: 'connector:door' }, { kind: 'key', key: STORED })
  await write(
    { owner: own, name: 'connector:door-oauth' },
    { kind: 'oauth', accessToken: ACCESS, refreshToken: null, expiresAt: null },
  )
  await write(
    { owner: { kind: 'person', personId: 'bob' }, name: 'connector:x' },
    {
      kind: 'key',
      key: BOB,
    },
  )
  await write(
    { owner: { kind: 'organization', organizationId: 'beta' }, name: 'connector:x' },
    {
      kind: 'key',
      key: ORG,
    },
  )
}

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

async function until<A>(look: () => Promise<A | undefined> | A | undefined): Promise<A> {
  for (let i = 0; i < 600; i++) {
    const found = await look()
    if (found !== undefined) return found
    await Bun.sleep(5)
  }
  throw new Error('timed out')
}

/** Says that `text` holds none of what Wica hides, and the rest as it was written. */
function hidesOnlyWhatWicaKnows(text: string, others = true) {
  expect(text).toContain(HIDDEN)
  for (const secret of [STORED, ACCESS, DECLARED]) expect(text).not.toContain(secret)
  if (others)
    for (const shown of [BOB, ORG, 'PGPASSWORD=hunter2-very-secret-pw'])
      expect(text).toContain(shown)
}

let wica: RunningWica
let cookie = ''
let client: ReturnType<typeof createWicaClient>
let id = ''
/** Everything the server sent the browser, over the socket and over HTTP. */
const received: string[] = []

beforeAll(async () => {
  wica = await startSinglePersonWica(
    (request) => {
      const last = request.view.at(-1)
      return last?.kind === 'message'
        ? opening(`call-${request.view.length}`)
        : reply('It is open.')
    },
    { tools: doorTools(), secrets: true },
  )
  if (!wica.secrets) throw new Error('no secrets')
  for (const personId of ['local', 'bob'])
    await wica.ports.auth.people.create({ id: personId, name: personId, at: new Date() })
  await wica.ports.orgs.createOrganization({ id: 'beta', name: 'Beta', createdAt: new Date() })
  await keep(wica.secrets, 'local')
  cookie = await wica.launch()
  client = createWicaClient({
    url: wica.url,
    fetch: async (request) => {
      request.headers.set('cookie', cookie)
      const answer = await fetch(request)
      received.push(await answer.clone().text())
      return answer
    },
    webSocket: (url) => {
      const socket = new WebSocket(url, { headers: { cookie } } as never)
      socket.addEventListener('message', (event) => received.push(String(event.data)))
      return socket
    },
  })
  id = value(await client.createAgent({ name: 'Porter' })).id
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

const items = async (journal: string): Promise<Item[]> => {
  const read = value(await client.read(`conversation:${journal}`, null))
  return read.kind === 'reload'
    ? read.entries.map((entry) => (entry.value as unknown as { item: Item }).item)
    : []
}

/** The bytes of a kept file as the browser downloads them, one character each. */
async function downloaded(uri: string): Promise<string> {
  const answer = await fetch(`${wica.url}/api/files/${fileOfUri(uri)}`, { headers: { cookie } })
  return String.fromCharCode(...new Uint8Array(await answer.arrayBuffer()))
}

test('the browser reads a call without the secrets Wica stores and the fields its tool declares, and the person who judges it sees it whole', async () => {
  const listener = client.conversationStream(id).listen(() => {})
  value(await client.send(id, { parts: [{ type: 'text', text: 'Open the shed' }] }))
  const callId = await until(async () => {
    const asked = (await items(id)).findLast((i) => i.kind === 'permission')
    return asked?.kind === 'permission' && asked.answer === 'pending' ? asked.callId : undefined
  })
  hidesOnlyWhatWicaKnows(received.join(''))

  // The person asks to see it: it comes whole, once, while it waits.
  expect(value(await client.waitingCall(id, callId)).call?.input).toEqual({
    door: 'shed',
    key: STORED,
    code: DECLARED,
    note: `${LOOKALIKE} ${BOB} ${ORG}`,
  })
  expect(received.pop()).toContain(STORED)
  expect(value(await client.waitingCall(id, 'another')).call).toBeNull()

  value(await client.decide(id, { callId, decision: { answer: 'allow' } }))
  await until(async () => ((await items(id)).some((i) => i.kind === 'text') ? true : undefined))
  expect(value(await client.waitingCall(id, callId)).call).toBeNull()

  // What came back: its text, its file of text and its picture, each without the token.
  const result = (await items(id)).find((i) => i.kind === 'tool_result')
  if (result?.kind !== 'tool_result') throw new Error('no result')
  const [said, file, image] = result.output as unknown as [
    { text: string },
    { uri: string },
    { uri: string },
  ]
  expect(said.text).toBe(`opened with ${HIDDEN}\nthen ${HIDDEN}\nalso ${LOOKALIKE} ${BOB} ${ORG}`)
  expect(await downloaded(file.uri)).toBe(`API_URL=https://example.org\nKEY=${HIDDEN}\n`)
  expect(await downloaded(image.uri)).toBe(
    `${String.fromCharCode(...PICTURE)}${HIDDEN}${String.fromCharCode(0xff)}`,
  )

  // The note of what ran before a rewrite holds neither what was sent nor what came back.
  const first = (await items(id)).find((i) => i.kind === 'message')!
  value(
    await client.edit(id, {
      itemId: first.id,
      parts: [{ type: 'text', text: 'Open the other shed' }],
    }),
  )
  const journal = await until(async () => {
    const now = value(await client.conversationInfo(id)).journal
    return now === id ? undefined : now
  })
  const note = await until(async () =>
    (await items(journal)).find((i) => i.kind === 'context' && i.meta?.['rewrite'] === 'ran'),
  )
  expect(JSON.stringify(note)).toContain('door__open')
  hidesOnlyWhatWicaKnows(received.join(''))
  listener.close()

  // The model goes on with what it knew, and what Wica stores is whole.
  const stored = await wica.runtime.log.snapshot(`conversation:${id}`)
  expect(JSON.stringify(stored)).toContain(STORED)
})

test('the note of what an agent planned shows no secret either, whole in its index or as a change', async () => {
  const start = value(await client.read(indexStream('local'), null))
  const planned = value(
    await wica.runtime.agents.setTimer(
      'local',
      id,
      { note: `open it with ${STORED}, not ${BOB}`, inMinutes: 60 },
      'agent',
    ),
  )
  received.length = 0
  const note = `open it with ${HIDDEN}, not ${BOB}`
  const all = value(await client.read(indexStream('local'), null))
  const change = value(await client.read(indexStream('local'), start.head))
  if (all.kind !== 'reload' || change.kind !== 'changes') throw new Error('not both ways')
  const key = `timer:${id}/${planned.id}`
  expect(all.entries.find((e) => e.key === key)?.value).toMatchObject({ note })
  expect(change.changes).toMatchObject([{ op: 'put', key, value: { note } }])
  // Nor does stopping it, putting it back or moving it, and the agent still finds it whole.
  value(await client.cancelTimer(id, planned.id))
  value(await client.restoreTimer(id, planned.id))
  const at = new Date(Date.now() + 7_200_000).toISOString()
  value(await client.postponeTimer(id, planned.id, { from: planned.nextAt.toISOString(), at }))
  expect(received.join('')).not.toContain(STORED)
  expect(value(await wica.runtime.agents.timers('local', id))[0]?.note).toContain(STORED)
  // What a check watches for is written by the agent too (ADR 0076).
  const watched = `check:${id}/k1`
  const entry = { id: 'k1', agentId: id, conversationId: id, everyMs: 60_000, state: 'watching' }
  const kept = { ...entry, note: `open it with ${STORED}, not ${BOB}` }
  value(await wica.runtime.log.append(indexStream('local'), [{ key: watched, value: kept }]))
  const read = value(await client.read(indexStream('local'), null))
  if (read.kind !== 'reload') throw new Error('not whole')
  expect(read.entries.find((e) => e.key === watched)?.value).toEqual({ ...entry, note })
})

test('a person whose secrets Wica cannot read keeps their list of rooms, with the notes of what is planned hidden whole', async () => {
  const log = shownLog(wica.runtime.log, {
    find: wica.runtime.agents.find,
    knownTo: async () => fail({ _tag: 'StorageUnavailable', cause: 'no master key' }),
  })
  const read = value(await log.snapshot(indexStream('local')))
  expect(read.entries.map(({ key }) => key)).toContain(`agent:${id}`)
  const notes = read.entries.flatMap(({ key, value: it }) =>
    key.startsWith('timer:') || key.startsWith('check:') ? [(it as { note: string }).note] : [],
  )
  expect(notes).toEqual([HIDDEN, HIDDEN])
})

test('a program with a key reads the conversation and the account export without them (ADR 0060)', async () => {
  // Runs after the test above, so the log holds the call whole, before and after its rewrite.
  expect(JSON.stringify(await wica.runtime.log.snapshot(`conversation:${id}`))).toContain(STORED)
  const made = await fetch(`${wica.url}/auth/api-keys`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Garden script', unasked: 'pending' }),
  })
  const { token } = (await made.json()) as { token: string }
  const root = { kind: 'agent', id } as const
  const note = { root, path: 'door.md', text: `Open with ${STORED}.`, links: [], askedBy: [] }
  value(await wica.ports.notes.write(note, null, new Date()))
  for (const headers of [{ authorization: `Bearer ${token}` }, { cookie }]) {
    const exported = await fetch(`${wica.url}/api/me/export`, { headers })
    const file = JSON.stringify(await accountIn(exported))
    expect([exported.status, file.includes('door__open')]).toEqual([200, true])
    hidesOnlyWhatWicaKnows(file)
    expect(file).toContain(`Open with ${HIDDEN}.`)
    const read = await fetch(`${wica.url}/api/conversations/${id}/messages?limit=200`, { headers })
    expect(read.status).toBe(200)
    hidesOnlyWhatWicaKnows(await read.text())
  }
})

test('an agent that reads its conversation again gets it without them, and the secrets of its organization are hidden too', async () => {
  /** A secret of Ada's organization, whose secrets she may use. */
  const ACME = 'acme-token-1618033988'
  /** What each request to the model ended with. */
  const seen: string[] = []
  const t = await whole({
    tools: doorTools(),
    script: (request) => {
      const last = request.view.at(-1)
      seen.push(JSON.stringify(last))
      if (last?.kind !== 'message') return reply('Done.')
      const said = JSON.stringify(last)
      if (said.includes('OPEN')) return opening(`open-${request.view.length}`, ` ${ACME}`)
      const read = /READ ([^"\\]+)/u.exec(said)?.[1]
      return read === undefined
        ? reply('Done.')
        : callTool(`read-${request.view.length}`, 'use_wica_tool', {
            tool: 'read_messages',
            input: { conversation: read },
          })
    },
  })
  try {
    await t.ports.orgs.createOrganization({ id: 'beta', name: 'Beta', createdAt: t.now() })
    await keep(t.secrets, 'ada')
    const acme = { kind: 'organization', organizationId: 'acme' } as const
    value(await t.secrets.write({ owner: acme, name: 'connector:y' }, { kind: 'key', key: ACME }))
    const ada = asPerson('ada')
    await t.wica.services.byPerson(ada, 'send_to_conversation', {
      conversation: t.agent,
      text: 'OPEN',
    })
    await t.settle()
    // The call waits for Ada; she allows it, and the door's tool answers.
    const before = JSON.stringify(
      await t.wica.services.byPerson(ada, 'read_messages', { conversation: t.agent }),
    )
    const callId = /"callId":"(open-\d+)"/u.exec(before)?.[1]
    if (callId === undefined) throw new Error('no call')
    expect(
      await t.wica.services.byPerson(ada, 'decide_call', {
        conversation: t.agent,
        callId,
        decision: { answer: 'allow' },
      }),
    ).not.toHaveProperty('error')
    await t.settle()
    await t.wica.services.byPerson(ada, 'send_to_conversation', {
      conversation: t.agent,
      text: `READ ${t.agent}`,
    })
    await t.settle()
    // What read_messages gave it, rather than the door's own answer.
    const read = seen.findLast((it) => it.includes('door__open') && it.includes('read-')) ?? ''
    hidesOnlyWhatWicaKnows(read)
    expect(read).not.toContain(ACME)
    expect(read).toContain(`then ${HIDDEN}`)
  } finally {
    await t.close()
  }
})
