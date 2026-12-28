// `wica acp` end to end: a scripted editor speaks ACP to the agent, whose sessions are
// conversations of a real local server reached through Wica's client, with a scripted model.

import { afterEach, describe, expect, test } from 'bun:test'
import * as acp from '@agentclientprotocol/sdk'
import { acpAgent } from '@workers-intelligence-commons/acp'
import { type Item, type ModelPort, modelFromPromise } from '@workers-intelligence-commons/harness'
import { callTool, reply, type Script } from '@workers-intelligence-commons/testing'
import {
  conversationStream,
  type WicaClient,
  type StreamEvent,
} from '@workers-intelligence-commons/wica-client'
import { wicaSessions, type SessionRecord, sessionFile } from '../src/acp/index.ts'
import { startLocalServer } from './fixtures.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

function memoryRecord(): SessionRecord & { held: Map<string, string> } {
  const held = new Map<string, string>()
  return {
    held,
    get: async (id) => held.get(id) ?? null,
    set: async (id, agentId) => void held.set(id, agentId),
  }
}

type Editor = {
  client?: (app: acp.ClientApp) => acp.ClientApp
  record?: SessionRecord
  /** Changes Wica's client the sessions use, for example to stand in for Wica. */
  wicaClient?: (client: WicaClient) => WicaClient
}

async function setup(script: Script | ModelPort, secret?: string) {
  const wica = await startLocalServer({
    ...(typeof script === 'function' ? { script } : { model: script }),
    ...(secret === undefined ? {} : { secret }),
  })
  cleanups.push(wica.stop)
  const record = memoryRecord()
  let sessionCount = 0

  /** One editor connection, as one run of `wica acp`, doing `op`. */
  function connect<T>(op: (ctx: acp.ClientContext) => Promise<T>, editor: Editor = {}) {
    const updates: acp.SessionUpdate[] = []
    const { sessions, newSession } = wicaSessions({
      client: (editor.wicaClient ?? ((c) => c))(wica.client()),
      record: editor.record ?? record,
      newId: () => `session-${++sessionCount}`,
      title: (cwd) => cwd.split('/').at(-1) ?? cwd,
      followWithinMs: 5_000,
    })
    const agent = acpAgent({
      sessions: () => sessions,
      newConversationId: newSession,
      now: () => new Date().toISOString(),
    })
    const app = (editor.client ?? ((a) => a))(
      acp.client().onNotification('session/update', ({ params }) => {
        updates.push(params.update)
      }),
    )
    const result = app.connectWith(agent, async (ctx) => {
      await ctx.request('initialize', {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: {},
      })
      return op(ctx)
    })
    return { result, updates }
  }

  /** The items of the Wica conversation behind a session. */
  async function items(sessionId: string): Promise<Item[]> {
    const agentId = record.held.get(sessionId) ?? sessionId
    const read = await wica.client().read(conversationStream(agentId), null)
    if (!read.ok || read.value.kind !== 'reload') throw new Error('unreadable conversation')
    return read.value.entries
      .map((e) => e.value as unknown as { seq: number; item: Item })
      .toSorted((a, b) => a.seq - b.seq)
      .map((e) => e.item)
  }

  return { wica, record, connect, items }
}

const open = (ctx: acp.ClientContext) =>
  ctx.request('session/new', { cwd: '/home/ada/project', mcpServers: [] })
const prompt = (ctx: acp.ClientContext, sessionId: string, text: string) =>
  ctx.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] })

const kinds = (items: Item[]) => items.map((i) => i.kind)
const texts = (updates: acp.SessionUpdate[]) =>
  updates.flatMap((u) =>
    u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text' ? [u.content.text] : [],
  )

describe('a session', () => {
  test('opens a conversation of Wica without agent, and a prompt brings back the answer', async () => {
    const s = await setup(() => reply('Hello from Wica'))
    const { result, updates } = s.connect(async (ctx) => {
      const { sessionId } = await open(ctx)
      return { sessionId, ...(await prompt(ctx, sessionId, 'Hi')) }
    })
    const { sessionId, stopReason } = await result
    expect(stopReason).toBe('end_turn')
    expect(texts(updates).join('')).toBe('Hello from Wica')

    const threadId = s.record.held.get(sessionId)
    const thread = await s.wica.client().conversationInfo(threadId!)
    expect(thread).toMatchObject({ ok: true, value: { agent: null, title: 'project' } })
    expect(kinds(await s.items(sessionId))).toContain('message')
    expect((await s.items(sessionId)).at(-1)).toMatchObject({
      kind: 'text',
      text: 'Hello from Wica',
    })
  })

  test('opened again in a later run, returns to the same conversation', async () => {
    const s = await setup((_, n) => reply(`Answer ${n + 1}`))
    // Each run reads the sessions' file afresh, as two runs of `wica acp` do.
    const run = () => ({ record: sessionFile(s.wica.paths.sessions, s.wica.url) })
    const first = s.connect(async (ctx) => {
      const { sessionId } = await open(ctx)
      await prompt(ctx, sessionId, 'One')
      return sessionId
    }, run())
    const sessionId = await first.result

    const again = s.connect(async (ctx) => {
      await ctx.request('session/load', { sessionId, cwd: '/home/ada/project', mcpServers: [] })
      return prompt(ctx, sessionId, 'Two')
    }, run())
    expect((await again.result).stopReason).toBe('end_turn')
    // The history comes first, then the new answer, in as many pieces as it streamed.
    expect(texts(again.updates).join('')).toBe('Answer 1Answer 2')
    const threadId = await run().record.get(sessionId)
    expect(
      (await s.items(threadId!)).filter((i) => i.kind === 'message' || i.kind === 'text'),
    ).toHaveLength(4)
    // Another server's sessions are kept apart.
    expect(await sessionFile(s.wica.paths.sessions, 'http://127.0.0.1:1').get(sessionId)).toBeNull()
  })

  test('opens the conversation of an agent the editor names', async () => {
    const s = await setup(() => reply('Agent here'))
    const client = s.wica.client()
    const created = await client.createAgent({ name: 'Helper' })
    if (!created.ok) throw new Error('no agent')
    const agentId = created.value.id
    // ACP opens only a conversation that holds something.
    await client.send(agentId, { parts: [{ type: 'text', text: 'Hello' }] })
    while ((await s.items(agentId)).at(-1)?.kind !== 'text') await Bun.sleep(10)
    const { result } = s.connect(async (ctx) => {
      await ctx.request('session/load', {
        sessionId: agentId,
        cwd: '/home/ada/project',
        mcpServers: [],
      })
      return prompt(ctx, agentId, 'Hi')
    })
    expect((await result).stopReason).toBe('end_turn')
    expect((await s.items(agentId)).at(-1)).toMatchObject({ kind: 'text', text: 'Agent here' })
  })

  test('that names no conversation of the person is not found', async () => {
    const s = await setup(() => reply('unused'))
    const { result } = s.connect((ctx) =>
      ctx.request('session/load', { sessionId: 'no-such-agent', cwd: '/', mcpServers: [] }),
    )
    expect(result).rejects.toThrow()
  })
})

describe('the person decides in the editor', () => {
  test('a permission Wica leaves pending', async () => {
    const s = await setup((request) =>
      request.view.some((e) => e.kind === 'tool_result')
        ? reply('Searched')
        : callTool('k1', 'search_history', { query: 'x' }),
    )
    const set = await s.wica
      .client()
      .setPermission({ level: 'person' }, { action: 'search_history', answer: 'ask' })
    expect(set.ok).toBe(true)
    const asked: string[] = []
    const { result } = s.connect(
      async (ctx) => {
        const { sessionId } = await open(ctx)
        return { sessionId, ...(await prompt(ctx, sessionId, 'Search')) }
      },
      {
        client: (app) =>
          app.onRequest('session/request_permission', ({ params }) => {
            asked.push(params.toolCall.toolCallId)
            return { outcome: { outcome: 'selected', optionId: 'allow' } }
          }),
      },
    )
    const { sessionId, stopReason } = await result
    expect(stopReason).toBe('end_turn')
    expect(asked).toEqual(['k1'])
    const items = await s.items(sessionId)
    expect(items.findLast((i) => i.kind === 'permission')).toMatchObject({ answer: 'allow' })
    expect(items.at(-1)).toMatchObject({ kind: 'text', text: 'Searched' })
  })

  test('a call that holds what Wica hides is answered in Wica, and the editor offers no allow', async () => {
    const s = await setup(
      (request) =>
        request.view.some((e) => e.kind === 'tool_result')
          ? reply('Searched')
          : callTool('k1', 'search_history', { query: 'password: hunter-sent' }),
      // Wica keeps it as a secret of the person, so it hides it (ADR 0060).
      'hunter-sent',
    )
    await s.wica
      .client()
      .setPermission({ level: 'person' }, { action: 'search_history', answer: 'ask' })
    const asked: unknown[] = []
    const { result, updates } = s.connect(
      async (ctx) => {
        const { sessionId } = await open(ctx)
        return { sessionId, ...(await prompt(ctx, sessionId, 'Search')) }
      },
      {
        client: (app) =>
          app.onRequest('session/request_permission', ({ params }) => {
            asked.push(params.toolCall.rawInput)
            return { outcome: { outcome: 'selected', optionId: 'allow' } }
          }),
      },
    )
    const { sessionId, stopReason } = await result
    expect([stopReason, asked]).toEqual(['end_turn', []])
    expect(texts(updates).join('')).toContain('Answer this one in Wica.')
    const items = await s.items(sessionId)
    expect(items.findLast((i) => i.kind === 'permission')).toMatchObject({ answer: 'pending' })
    expect(JSON.stringify(items)).not.toContain('hunter-sent')
  })

  test('the answer to an ask_user question', async () => {
    const s = await setup((request) =>
      request.view.some((e) => e.kind === 'tool_result' || e.kind === 'tool_outcome')
        ? reply('Thanks')
        : callTool('q1', 'ask_user', { question: 'Go on?', kind: 'confirm' }),
    )
    const { result } = s.connect(
      async (ctx) => {
        const { sessionId } = await open(ctx)
        return { sessionId, ...(await prompt(ctx, sessionId, 'Ask me')) }
      },
      {
        client: (app) =>
          app.onRequest('session/request_permission', () => ({
            outcome: { outcome: 'selected', optionId: 'yes' },
          })),
      },
    )
    const { sessionId, stopReason } = await result
    expect(stopReason).toBe('end_turn')
    const items = await s.items(sessionId)
    expect(items.find((i) => i.kind === 'tool_result')).toMatchObject({
      callId: 'q1',
      output: [{ type: 'text', text: 'Yes.' }],
    })
    expect(items.at(-1)).toMatchObject({ kind: 'text', text: 'Thanks' })
  })
})

describe('cancelling in the editor', () => {
  test('stops the agent on Wica and keeps what it had written', async () => {
    const { promise: writing, resolve: started } = Promise.withResolvers<void>()
    // A model that writes until it is stopped.
    const endless = modelFromPromise({
      contextSize: 100_000,
      reasoningLevels: [],
      stream: async function* (_request, signal) {
        started()
        yield { type: 'text_delta', text: 'Thinking' }
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      },
    })
    const s = await setup(endless)
    const { result, updates } = s.connect(async (ctx) => {
      const { sessionId } = await open(ctx)
      const pending = prompt(ctx, sessionId, 'Think')
      await writing
      // The text the model streams reaches the editor while it writes.
      while (!texts(updates).includes('Thinking')) await Bun.sleep(5)
      await ctx.notify('session/cancel', { sessionId })
      return { sessionId, ...(await pending) }
    })
    const { sessionId, stopReason } = await result
    expect(stopReason).toBe('cancelled')
    let items = await s.items(sessionId)
    for (let i = 0; i < 100 && !items.some((item) => 'stopped' in item); i++) {
      await Bun.sleep(10)
      items = await s.items(sessionId)
    }
    // What the model had written stays, marked as stopped (ADR 0060).
    expect(items.at(-1)).toMatchObject({ kind: 'text', text: 'Thinking', stopped: true })
  })
})

describe('a stream Wica stops serving', () => {
  test('ends the running turn instead of waiting for ever', async () => {
    const { promise: writing, resolve: started } = Promise.withResolvers<void>()
    const endless = modelFromPromise({
      contextSize: 100_000,
      reasoningLevels: [],
      stream: async function* (_request, signal) {
        started()
        yield { type: 'text_delta', text: 'Thinking' }
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      },
    })
    const s = await setup(endless)
    // Wica's refusal, as the follower reports it when the person's rights are gone.
    const refusal: { send?: () => void } = {}
    const refusing = (client: WicaClient): WicaClient => ({
      ...client,
      conversationStream: (agentId) => {
        const stream = client.conversationStream(agentId)
        return {
          ...stream,
          listen: (onEvent: (event: StreamEvent) => void) => {
            refusal.send = () => onEvent({ type: 'status', status: 'forbidden' })
            return stream.listen(onEvent)
          },
        }
      },
    })
    const { result, updates } = s.connect(
      async (ctx) => {
        const { sessionId } = await open(ctx)
        const pending = prompt(ctx, sessionId, 'Think')
        await writing
        while (!texts(updates).includes('Thinking')) await Bun.sleep(5)
        refusal.send?.()
        return pending.then(
          () => 'answered',
          () => 'failed',
        )
      },
      { wicaClient: refusing },
    )
    const ended = await Promise.race([result, Bun.sleep(2_000).then(() => 'still waiting')])
    expect(ended).toBe('failed')
  })
})

describe('wica acp without a server', () => {
  test('runs a local server for as long as the editor keeps it', async () => {
    const { mkdtemp, mkdir, rm, writeFile } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { cliPaths } = await import('../src/paths.ts')
    const { runningLocalServer } = await import('../src/local-record.ts')
    const home = await mkdtemp(join(tmpdir(), 'wica-editor-'))
    cleanups.push(() => rm(home, { recursive: true, force: true }))
    const env = {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: join(home, 'config'),
      XDG_STATE_HOME: join(home, 'state'),
      WICA_WEB: join(home, 'no-build'),
    }
    const paths = cliPaths(env, home)
    await mkdir(join(home, 'config', 'wica'), { recursive: true })
    await writeFile(paths.machine.settings, JSON.stringify({ folders: [home] }))
    const child = Bun.spawn(['bun', new URL('./acp-main.ts', import.meta.url).pathname], {
      env,
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} },
      })}\n`,
    )
    child.stdin.flush()
    const reader = child.stdout.getReader()
    const { value } = await reader.read()
    const answer = JSON.parse(new TextDecoder().decode(value).split('\n')[0]!) as { id: number }
    expect(answer.id).toBe(1)
    const running = await runningLocalServer(paths.localServer)
    expect(running.ok && running.value?.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    await child.stdin.end()
    expect(await child.exited).toBe(0)
    expect(await runningLocalServer(paths.localServer)).toEqual({ ok: true, value: null })
  }, 20_000)
})

describe('wica acp that cannot reach Wica', () => {
  test('tells the editor why when it opens a session, instead of closing the connection', async () => {
    const { PassThrough } = await import('node:stream')
    const { acp: runAcp, refuseEditor } = await import('../src/commands/acp.ts')
    const h = await startLocalServer()
    cleanups.push(h.stop)
    const input = new PassThrough()
    const output = new PassThrough()
    const answers: unknown[] = []
    output.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n').filter(Boolean))
        answers.push(JSON.parse(line))
    })
    const logged: string[] = []
    const ran = runAcp({
      paths: h.paths,
      wica: 'https://wica.example',
      log: (line) => logged.push(line),
      local: { env: h.env, home: h.home, keychain: null },
      refuse: (reason) => refuseEditor(reason, input, output),
    })
    const reason =
      'The command line is not signed in to https://wica.example: run wica login https://wica.example.'
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: 1 } })}\n`,
    )
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'session/new', params: { cwd: '/tmp', mcpServers: [] } })}\n`,
    )
    input.end()
    expect(await ran).toBe(1)
    expect(logged).toEqual([reason])
    expect(answers).toEqual([
      expect.objectContaining({ id: 0, result: expect.objectContaining({ protocolVersion: 1 }) }),
      { jsonrpc: '2.0', id: 1, error: { code: -32000, message: reason } },
    ])
  })
})

test('a prompt through a proxy whose Wica is down says so, with no internal name', async () => {
  const { createWicaClient: client } = await import('@workers-intelligence-commons/wica-client')
  const proxy = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response('', { status: 502 }),
  })
  cleanups.push(async () => proxy.stop(true))
  const s = await setup(() => reply('unused'))
  const { result } = s.connect(
    async (ctx) => {
      const { sessionId } = await open(ctx)
      return prompt(ctx, sessionId, 'Hi')
    },
    { wicaClient: () => client({ url: `http://127.0.0.1:${proxy.port}` }) },
  )
  const failed = await result.then(
    () => null,
    (error: unknown) => error,
  )
  expect(String((failed as Error).message)).toContain(
    'The server answered with status 502, which is not an answer of Wica: it may be down, or a proxy in front of it may not reach it.',
  )
  expect(String((failed as Error).message)).not.toContain('UnexpectedResponse')
})
