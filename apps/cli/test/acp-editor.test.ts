// The editor's files as tools of this machine during a `wica acp` session (ADR 0017): an agent of
// a real local server calls the editor's tool on the machine, the machine hands the call to the
// editor's connection over the machine's socket, and a scripted editor answers. The machine's
// settings allow that editor by the name it gives at `initialize` (ADR 0053).

import { afterEach, expect, test } from 'bun:test'
import { readFile, writeFile } from 'node:fs/promises'
import * as acp from '@agentclientprotocol/sdk'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { serveEditor, type SessionRecord } from '@workers-intelligence-commons/wica-acp'
import { attachOverSocket, attachSocketPath } from '@workers-intelligence-commons/wica-machine'
import { webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { startLocalMachine } from '../src/local-machine.ts'
import { startLocalServer } from './fixtures.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

/**
 * The two ends of an ACP connection inside this process. `leave` ends what the agent reads, as an
 * editor that quits closes the standard input of `wica acp`.
 */
function streamPair() {
  const toClient = new TransformStream<Uint8Array, Uint8Array>()
  let input: TransformStreamDefaultController<Uint8Array> | undefined
  const toAgent = new TransformStream<Uint8Array, Uint8Array>({
    start: (controller) => void (input = controller),
  })
  return {
    agent: acp.ndJsonStream(toClient.writable, toAgent.readable),
    editor: acp.ndJsonStream(toAgent.writable, toClient.readable),
    leave: () => input?.terminate(),
  }
}

const memoryRecord = (): SessionRecord & { held: Map<string, string> } => {
  const held = new Map<string, string>()
  return {
    held,
    get: async (id) => held.get(id) ?? null,
    set: async (id, agentId) => void held.set(id, agentId),
  }
}

test("an agent of Wica reaches the editor's files through this machine while the editor stays", async () => {
  let machineId = ''
  let seen = ''
  let afterLeaving = ''
  const asked: { summary: string; eachTime: string | undefined }[] = []
  const h = await startLocalServer({
    script: (request, n) => {
      if (n === 0)
        return callTool('c1', 'machines__call_machine_tool', {
          machine: machineId,
          tool: 'Zed__read_text_file',
          arguments: { path: 'notes.txt' },
        })
      if (n === 1) {
        seen = JSON.stringify(request)
        return reply('Read it.')
      }
      if (n === 2) return callTool('c2', 'machines__list_machine_tools', { machine: machineId })
      // What list_machine_tools answered, the last result the agent sees.
      afterLeaving = JSON.stringify(request.view.findLast((e) => e.kind === 'tool_result'))
      return reply('Listed.')
    },
  })
  cleanups.push(h.stop)
  const settings = JSON.parse(await readFile(h.paths.machine.settings, 'utf8'))
  await writeFile(h.paths.machine.settings, JSON.stringify({ ...settings, programs: ['Zed'] }))
  const socket = attachSocketPath(h.paths.localMachineState)
  const machine = await startLocalMachine({
    wica: h.url,
    cookie: h.cookie,
    statePath: h.paths.localMachineState,
    keysFolder: h.paths.machine.keys,
    keychain: null,
    suites: webSuites,
    env: h.env,
    home: h.home,
    attachPath: socket,
    ask: async ({ summary, eachTime }) => {
      asked.push({ summary, eachTime })
      return 'once'
    },
  })
  if (!machine.ok) throw new Error(`the machine did not start: ${machine.failure._tag}`)
  cleanups.push(machine.value.stop)
  for (let i = 0; i < 100 && machineId === ''; i++) {
    const listed = (await (await h.get('/machines')).json()) as {
      machines: { id: string; online: boolean }[]
    }
    machineId = listed.machines.find((m) => m.online)?.id ?? ''
    if (machineId === '') await Bun.sleep(20)
  }
  const rules = await h.client().setPermissionRules([
    { tool: 'machines__call_machine_tool', answer: 'allow' },
    { tool: 'machines__list_machine_tools', answer: 'allow' },
  ])
  expect(rules.ok).toBe(true)

  const streams = streamPair()
  const record = memoryRecord()
  const served = serveEditor({
    stream: streams.agent,
    client: h.client(),
    record,
    newId: () => 'session-1',
    title: () => 'project',
    followWithinMs: 5_000,
    now: () => new Date().toISOString(),
    agentInfo: { name: 'wica', version: '0.0.0' },
    machine: attachOverSocket(socket),
  })
  const read: string[] = []
  const answer = await acp
    .client()
    .onRequest('fs/read_text_file', ({ params }) => {
      read.push(params.path)
      return { content: 'what the editor holds, unsaved' }
    })
    .connectWith(streams.editor, async (ctx) => {
      await ctx.request('initialize', {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientInfo: { name: 'Zed', version: '1.0.0' },
        clientCapabilities: { fs: { readTextFile: true, writeTextFile: false } },
      })
      const { sessionId } = await ctx.request('session/new', {
        cwd: '/home/ada/project',
        mcpServers: [],
      })
      return ctx.request('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: 'Read my notes.' }],
      })
    })
  expect(answer.stopReason).toBe('end_turn')
  // The path is taken from the session's folder, and the editor gives its own content.
  expect(read).toEqual(['/home/ada/project/notes.txt'])
  expect(seen).toContain('what the editor holds, unsaved')
  // The editor acts outside what keeps commands away from Wica's own files, so the person is asked
  // about the call, with what it holds, though the settings allow the program (ADR 0056).
  expect(asked).toEqual([
    {
      summary: expect.stringContaining('Zed__read_text_file with {"path":"notes.txt"}'),
      eachTime: expect.stringContaining('asks you each time'),
    },
  ])

  // Once the editor leaves, the machine no longer offers its tools.
  streams.leave()
  await served
  const threadId = record.held.get('session-1')
  if (threadId === undefined) throw new Error('the session opened no conversation')
  const sent = await h.client().send(threadId, { parts: [{ type: 'text', text: 'List.' }] })
  expect(sent.ok).toBe(true)
  for (let i = 0; i < 200; i++) {
    if (afterLeaving !== '') break
    await Bun.sleep(20)
  }
  expect(afterLeaving).toContain('"callId":"c2"')
  expect(afterLeaving).toContain('\\"tools\\": []')
})
