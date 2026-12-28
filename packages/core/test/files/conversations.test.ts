import { GUEST_PROVIDER } from '../../src/auth/port.ts'
// What a call returns as a file, from the call to the browser, the model, the export and the
// erasure (ADR 0072), against a real server whose model is scripted.

import { afterEach, describe, expect, test } from 'bun:test'
import {
  type ModelRequest,
  toolsFromPromise,
  type ToolSpec,
} from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { createWicaClient, type Item } from '@workers-intelligence-commons/wica-client'
import { fileOfUri } from '@workers-intelligence-commons/wica-client/api'
import { UNSETTLED_MS } from '../../src/files/files.ts'
import { unzip } from '../fixtures/unzip.ts'
import { startSinglePersonWica } from '../fixtures/wica.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(Bun.inspect(result.failure))
  return result.value
}
const failure = (result: { ok: true } | { ok: false; failure: { _tag: string } }) =>
  result.ok ? 'it worked' : result.failure._tag

const PLAN = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
const inAddress = (text: string) => `data:image/svg+xml;base64,${btoa(text)}`

const draw: ToolSpec = {
  name: 'plans__draw',
  description: 'Draws a plan.',
  inputSchema: { type: 'object' },
  modes: ['awaited'],
  annotations: { readOnlyHint: true },
}

const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

async function start() {
  let file = PLAN
  let at = Date.now()
  const requests: ModelRequest[] = []
  const wica = await startSinglePersonWica(
    (request) => {
      requests.push(request)
      const last = request.view.at(-1)
      return last?.kind === 'message' && JSON.stringify(last).includes('DRAW')
        ? callTool(`draw-${request.view.length}`, draw.name, {})
        : reply('Here it is.')
    },
    {
      now: () => new Date(at),
      tools: toolsFromPromise({
        list: () => [draw],
        run: async () => ({
          type: 'done',
          output: [{ type: 'file', uri: inAddress(file), mediaType: 'image/svg+xml', sha256: 'x' }],
        }),
      }),
    },
  )
  closing.push(async () => {
    await wica.settle()
    await wica.stop()
  })
  const cookie = await wica.launch()
  const client = createWicaClient({
    url: wica.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
  })
  const items = async (stream: string) => {
    const read = value(await client.read(`conversation:${stream}`, null))
    if (read.kind !== 'reload') return []
    return read.entries.map((entry) => (entry.value as unknown as { item: Item }).item)
  }
  return {
    wica,
    client,
    cookie,
    requests,
    returns: (text: string) => void (file = text),
    later: (ms: number) => void (at += ms),
    /** Has the agent draw, and returns what the conversation holds of the drawing. */
    async drawn(id: string) {
      value(await client.send(id, { parts: [{ type: 'text', text: 'DRAW' }] }))
      const result = await (async () => {
        for (let round = 0; round < 400; round++) {
          await wica.settle()
          const held = await items(id)
          const waiting = held.findLast((i) => i.kind === 'permission')
          if (waiting?.kind === 'permission' && waiting.answer === 'pending')
            await client.decide(id, { callId: waiting.callId, decision: { answer: 'allow' } })
          const found = held.findLast((i) => i.kind === 'tool_result')
          if (found && held.some((i) => i.kind === 'text')) return found
          await Bun.sleep(5)
        }
        throw new Error(`the call did not end: ${JSON.stringify(await items(id))}`)
      })()
      if (result.kind !== 'tool_result') throw new Error('no result')
      return result.output[0] as { type: string; uri: string; text: string }
    },
    /** What the model received last of the drawing. */
    sent: () =>
      requests
        .at(-1)
        ?.view.flatMap((entry) => ('output' in entry ? entry.output : []))
        .at(-1) as unknown as { type: string; uri: string },
  }
}

describe('a file that a call returns', () => {
  test('is kept in the store, named by the conversation, and given whole to the model', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    const part = await t.drawn(agent.id)
    const id = fileOfUri(part.uri) as string
    expect(new TextDecoder().decode(t.wica.store.held.get(id))).toBe(PLAN)
    expect(
      JSON.stringify(await t.wica.runtime.log.snapshot(`conversation:${agent.id}`)),
    ).not.toContain(btoa(PLAN))
    expect(t.sent().uri).toBe(inAddress(PLAN))
    // A later message sends it again, as the journal did.
    value(await t.client.send(agent.id, { parts: [{ type: 'text', text: 'And now?' }] }))
    await t.wica.settle()
    expect(t.sent().uri).toBe(inAddress(PLAN))
    expect(value(await t.client.files(agent.id)).files).toEqual([
      expect.objectContaining({ id, origin: 'call', name: 'file.svg', size: PLAN.length }),
    ])
  })

  test('never runs as a page of Wica, and its address alone opens nothing', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    const address = `${t.wica.url}/api/files/${fileOfUri((await t.drawn(agent.id)).uri)}`
    const answer = await fetch(address, { headers: { cookie: t.cookie } })
    expect(await answer.text()).toBe(PLAN)
    expect(answer.headers.get('content-type')).toBe('application/octet-stream')
    expect(answer.headers.get('content-disposition')).toStartWith('attachment')
    expect(answer.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
    expect((await fetch(address)).status).toBe(401)
    const head = await fetch(address, { method: 'HEAD', headers: { cookie: t.cookie } })
    expect([head.status, head.headers.get('content-length')]).toEqual([200, String(PLAN.length)])

    // Bob, who may read neither the agent nor its file, learns nothing of it.
    await t.wica.ports.auth.people.create({ id: 'bob', name: 'Bob', at: new Date() })
    const { signedIn } = await import('../fixtures/signed-in.ts')
    const headers = await signedIn(t.wica.ports.auth, 'bob')
    for (const method of ['GET', 'DELETE']) {
      const refused = await fetch(address, { method, headers })
      expect([refused.status, await refused.json()]).toEqual([404, { error: 'UnknownFile' }])
    }
    const made = await fetch(`${address}-none`, { headers })
    expect([made.status, await made.json()]).toEqual([404, { error: 'UnknownFile' }])
  })

  test('is read only by the model of its own conversation', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    const { uri } = await t.drawn(agent.id)
    const other = value(await t.client.createAgent({ name: 'Other' }))
    const file = { type: 'file', uri, mediaType: 'image/svg+xml', sha256: 'x' } as const
    await t.wica.runtime.agents.send('local', other.id, [file as never])
    await t.wica.settle()
    expect(JSON.stringify(t.requests.at(-1)?.view)).not.toContain(btoa(PLAN))
  })

  test('stays in the conversation when the store is down, and the call is not run again', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    t.wica.store.broken.put = true
    const said = console.error
    console.error = () => undefined
    const part = await t.drawn(agent.id)
    console.error = said
    expect(part.uri).toBe(inAddress(PLAN))
    expect(t.requests).toHaveLength(2)
    expect(t.sent().uri).toBe(inAddress(PLAN))
    // A conversation kept before Wica had a store holds its files the same way, and stays readable.
    t.wica.store.broken.put = false
    value(await t.client.send(agent.id, { parts: [{ type: 'text', text: 'And now?' }] }))
    await t.wica.settle()
    expect(t.sent().uri).toBe(inAddress(PLAN))
  })

  test('larger than Wica keeps is replaced by words that say so', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    t.returns('x'.repeat(t.wica.files.maxBytes + 1))
    const part = await t.drawn(agent.id)
    expect(part.type).toBe('text')
    expect(part.text).toContain('Wica did not keep it')
    expect(t.wica.store.held.size).toBe(0)
  })

  test('is kept as long as its conversation, through the settling, and erased with it', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    const id = fileOfUri((await t.drawn(agent.id)).uri) as string
    t.later(UNSETTLED_MS + 1)
    value(await t.wica.runtime.settleFiles())
    expect([...t.wica.store.held.keys()]).toEqual([id])
    value(await t.client.trash(agent.id))
    expect(t.wica.store.held.size).toBe(1)
    // The store refuses: nothing is erased half-way that cannot be asked again.
    t.wica.store.broken.remove = true
    expect(failure(await t.client.erase(agent.id))).toBe('StorageUnavailable')
    t.wica.store.broken.remove = false
    value(await t.client.erase(agent.id))
    expect(t.wica.store.held.size).toBe(0)
    expect(failure(await t.client.file(id))).toBe('UnknownFile')
  })

  test('is copied to the agent a conversation is given, so that erasing one leaves the other', async () => {
    const t = await start()
    const thread = value(await t.client.startConversation('A house'))
    const { uri } = await t.drawn(thread.id)
    // A first try whose store failed leaves the next one to finish it.
    t.wica.store.broken.put = true
    expect(failure(await t.client.giveAgent(thread.id, { name: 'Architect' }))).toBe(
      'StorageUnavailable',
    )
    t.wica.store.broken.put = false
    const agent = value(await t.client.giveAgent(thread.id, { name: 'Architect' }))
    const [copy] = value(await t.client.files(agent.id)).files
    expect(copy?.id).not.toBe(fileOfUri(uri))
    value(await t.client.trash(thread.id))
    value(await t.client.erase(thread.id))
    expect([...t.wica.store.held.keys()]).toEqual([copy?.id as string])
    value(await t.client.send(agent.id, { parts: [{ type: 'text', text: 'And now?' }] }))
    await t.wica.settle()
    expect(t.sent().uri).toBe(inAddress(PLAN))
    t.later(UNSETTLED_MS + 1)
    value(await t.wica.runtime.settleFiles())
    expect([...t.wica.store.held.keys()]).toEqual([copy?.id as string])
  })
})

const bring = (t: Awaited<ReturnType<typeof start>>, id: string, text: string) =>
  t.client.addFile(id, 'Été "2026".txt', new Blob([text], { type: 'text/plain' }))

describe('a file that a person brings', () => {
  test('is kept with its conversation until they remove it', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Diary' }))
    const file = value(await bring(t, agent.id, 'Dear diary'))
    expect(file).toMatchObject({ name: 'Été "2026".txt', mediaType: 'text/plain', size: 10 })
    expect(await value(await t.client.file(file.id)).text()).toBe('Dear diary')
    value(await t.client.removeFile(file.id))
    expect(value(await t.client.files(agent.id)).files).toEqual([])
    expect(t.wica.store.held.size).toBe(0)
  })

  test('larger than the limit is refused before its bytes are read', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Diary' }))
    const large = 'x'.repeat(t.wica.files.maxBytes + 1)
    expect(failure(await bring(t, agent.id, large))).toBe('FileTooLarge')
    expect(value(await t.client.files(agent.id)).files).toEqual([])
  })

  test('is in the export with the files of calls, and goes with the account', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    const drawn = fileOfUri((await t.drawn(agent.id)).uri) as string
    const brought = value(await bring(t, agent.id, 'Dear diary'))
    const lost = value(await bring(t, agent.id, 'lost'))
    t.wica.store.held.delete(lost.id)
    const entries = unzip(new Uint8Array(await value(await t.client.exportData()).arrayBuffer()))
    const read = (name: string) => new TextDecoder().decode(entries.get(name))
    expect(read(`files/${drawn}-file.svg`)).toBe(PLAN)
    expect(read(`files/${brought.id}-Été _2026_.txt`)).toBe('Dear diary')
    expect(entries.size).toBe(3)
    const { files } = JSON.parse(read('wica.json')) as { files: { id: string; path: string }[] }
    expect(files.find((file) => file.id === lost.id)?.path).toBeNull()
    expect(files.find((file) => file.id === brought.id)?.path).toBe(
      `files/${brought.id}-Été _2026_.txt`,
    )

    value(await t.client.deleteAccount())
    expect(t.wica.store.held.size).toBe(0)
  })

  test('is in an export that breaks off when the store fails, which never looks whole', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Diary' }))
    value(await bring(t, agent.id, 'Dear diary'))
    t.wica.store.broken.get = true
    const exported = fetch(`${t.wica.url}/api/me/export`, { headers: { cookie: t.cookie } })
    const read = await exported
      .then(async (answer) => unzip(new Uint8Array(await answer.arrayBuffer())))
      .then(
        () => 'whole',
        () => 'broken',
      )
    expect(read).toBe('broken')
  })

  test("follows a guest's conversation to the person who signs in, and outlives the guest", async () => {
    const t = await start()
    const guest = (await (await fetch(`${t.wica.url}/auth/guests`, { method: 'POST' })).json()) as {
      id: string
      secret: string
    }
    const key = `${guest.id}.${guest.secret}`
    const owner = value(
      await t.wica.ports.auth.people.owner({ provider: GUEST_PROVIDER, subject: guest.id }),
    )!
    const thread = value(await t.wica.runtime.agents.startConversation(owner, 'As a guest'))
    const about = { person: owner, conversationId: thread.id, name: 'a.txt', size: 5 }
    const file = value(
      await t.wica.files.add(
        { ...about, origin: 'call', mediaType: 'text/plain' },
        new Blob(['hello']).stream(),
      ),
    )
    expect(failure(await t.client.file(file.id))).toBe('UnknownFile')
    const taken = await fetch(`${t.wica.url}/api/me/guest-conversations`, {
      method: 'POST',
      headers: { cookie: t.cookie, 'x-wica-guest': key },
    })
    expect(taken.status).toBe(200)
    value(await t.wica.runtime.agents.eraseOwner(owner))
    expect(await value(await t.client.file(file.id)).text()).toBe('hello')
    value(await t.client.deleteAccount())
    expect(t.wica.store.held.size).toBe(0)
  })
})

describe('a file on a shelf (ADR 0073)', () => {
  test('is a copy of its own when a call returned it, kept as long as it is there', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    const part = await t.drawn(agent.id)
    const drawn = fileOfUri(part.uri) as string
    const { things } = value(await t.client.keepFile(agent.id, drawn))
    const file = things[0]?.file?.id as string
    expect(file).not.toBe(drawn)
    // Kept twice, it is there once.
    expect(value(await t.client.keepFile(agent.id, drawn)).things[0]?.id).toBe(things[0]!.id)
    t.later(UNSETTLED_MS + 1000)
    value(await t.wica.runtime.settleFiles())
    expect(t.wica.store.held.has(file)).toBe(true)
    value(await t.client.eraseThing(things[0]!.id))
    expect(t.wica.store.held.has(file)).toBe(false)
    expect(t.wica.store.held.has(drawn)).toBe(true)
  })

  test('is the one the person brought, which leaves with it and is in the export', async () => {
    const t = await start()
    const agent = value(await t.client.createAgent({ name: 'Architect' }))
    const other = value(await t.client.createAgent({ name: 'Other' }))
    const brought = value(
      await t.client.addFile(agent.id, 'list.txt', new Blob(['Milk'], { type: 'text/plain' })),
    )
    expect(failure(await t.client.keepFile(other.id, brought.id))).toBe('UnknownFile')
    const { things } = value(await t.client.keepFile(agent.id, brought.id))
    const thing = things[0]!
    expect(thing).toMatchObject({ kind: 'file', name: 'list.txt', file: { id: brought.id } })
    expect(failure(await t.client.removeFile(brought.id))).toBe('Forbidden')
    const text = value(await t.client.newText(agent.id, { name: 'Letter', text: 'Dear all' }))
    value(await t.client.saveText(text.id, { was: 'Dear all', text: 'Dear', action: 'a' }))
    const entries = unzip(new Uint8Array(await value(await t.client.exportData()).arrayBuffer()))
    const wica = JSON.parse(new TextDecoder().decode(entries.get('wica.json')))
    expect(wica.shelf.map(({ name }: { name: string }) => name)).toEqual(['list.txt', 'Letter'])
    expect(wica.shelf[1]).toMatchObject({
      conversationId: agent.id,
      text: 'Dear',
      versions: [{ text: 'Dear' }, { text: 'Dear all' }],
    })
    expect(wica.files.map(({ id }: { id: string }) => id)).toContain(brought.id)
    value(await t.client.eraseThing(thing.id))
    expect(t.wica.store.held.has(brought.id)).toBe(false)
  })
})

test('a guest keeps nothing on a shelf', async () => {
  const t = await start()
  const guest = (await (await fetch(`${t.wica.url}/auth/guests`, { method: 'POST' })).json()) as {
    id: string
    secret: string
  }
  const thread = value(
    await t.wica.runtime.agents.startConversation(
      value(await t.wica.ports.auth.people.owner({ provider: GUEST_PROVIDER, subject: guest.id }))!,
      'As a guest',
    ),
  )
  const answer = await fetch(`${t.wica.url}/api/conversations/${thread.id}/shelf`, {
    method: 'POST',
    headers: {
      'x-wica-guest': `${guest.id}.${guest.secret}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ name: 'x', text: 'y' }),
  })
  expect(answer.status).toBe(403)
})
