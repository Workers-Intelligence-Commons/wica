// An agent that calls its tools from scripts (ADR 0104), through the whole of Wica: each call a
// script makes has the permissions, the secrets and the askers of a call the agent makes itself.

import {
  type AssistantPart,
  type Item,
  type ItemOf,
  RUN_SCRIPT_TOOL,
  toolsFromPromise,
  type ToolSpec,
} from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { HIDDEN, RUN_SCRIPT } from '@workers-intelligence-commons/wica-client/api'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/told'
import { afterEach, expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { askedForCall, waitsForCall } from '../../src/agents/asked.ts'
import { requestedRange } from '../../src/agents/compaction.ts'
import { ranCalls } from '../../src/agents/rewrite.ts'
import { shownItem, sightOver } from '../../src/agents/shown.ts'
import { inPlaceTurnScripts } from '../../src/platform/scripts.ts'
import { turnScripts } from '../../src/scripts/adapters/process/node/turns.ts'
import { Known } from '../../src/secrets/known.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { wasm } from '../scripts/engine.ts'

const engines = {
  'in place': async () => inPlaceTurnScripts({ wasm: await WebAssembly.compile(await wasm) }),
  'in a process': async () =>
    turnScripts([
      process.execPath,
      fileURLToPath(new URL('../../../../apps/server/src/node/script-process.ts', import.meta.url)),
    ]),
}

const door: ToolSpec = {
  name: 'home_ada__open_door',
  description: 'Opens the door.',
  inputSchema: {
    type: 'object',
    properties: { code: { type: 'string', writeOnly: true }, door: { type: 'string' } },
  },
  modes: ['awaited'],
}

let opened: Whole | undefined
afterEach(async () => {
  await opened?.close()
  opened = undefined
})

const script = (code: string, id = 'run'): AssistantPart[] =>
  callTool(id, RUN_SCRIPT, { script: code })

/** Wica whose agents give `answers`, one at each response, then say they are done. */
async function open(answers: AssistantPart[][], engine: keyof typeof engines = 'in place') {
  const ran: unknown[] = []
  let n = 0
  const t = await whole({
    turnScripts: await engines[engine](),
    script: () => answers[n++] ?? reply('Done.'),
    tools: toolsFromPromise({
      list: async () => [door],
      run: async ({ input }) => {
        ran.push(input)
        return { type: 'done', output: [{ type: 'text', text: 'open' }] }
      },
    }),
  })
  opened = t
  await t.wica.agents.send('ada', t.agent, [{ type: 'text', text: 'Go' }])
  await t.settle()
  return { t, ran, items: () => t.itemsOf(t.agent) }
}

const functions = (items: readonly Item[]) =>
  items.filter((i): i is ItemOf<'function_call'> => i.kind === 'function_call')
const resultOf = (items: readonly Item[], callId: string) =>
  items.find((i): i is ItemOf<'tool_result'> => i.kind === 'tool_result' && i.callId === callId)

test('Wica names the tool of scripts as the harness does', () => {
  expect(RUN_SCRIPT).toBe(RUN_SCRIPT_TOOL.name)
})

for (const engine of Object.keys(engines) as (keyof typeof engines)[])
  test(`a new agent calls several of Wica's tools from one script, ${engine}`, async () => {
    const { t, items } = await open(
      [
        script(
          'const time = await functions.current_time({}); const list = await functions.list_agents({}); return [time.length > 0, list.includes("Papers")]',
        ),
      ],
      engine,
    )
    const all = await items()
    expect(all[0]).toMatchObject({ kind: 'opened', toolMode: 'script' })
    expect(t.model.requests[0]?.tools.map(({ name }) => name)).toEqual([
      'list_functions',
      'run_script',
    ])
    expect(functions(all).map(({ tool }) => tool)).toEqual(['current_time', 'list_agents'])
    expect(resultOf(all, 'run')?.output).toEqual([{ type: 'text', text: '[true,true]' }])
  }, 30_000)

test('a call of a script waits for the person, and runs once they allow it', async () => {
  const { t, ran, items } = await open([
    script('return await functions.home_ada__open_door({ door: "front" })'),
  ])
  const [call] = functions(await items())
  expect(ran).toEqual([])
  const waits = await t.wica.agents.waitingInput('ada', t.agent, call!.callId)
  expect(waits).toMatchObject({ ok: true, value: { tool: door.name, input: { door: 'front' } } })
  await t.wica.agents.decide('ada', t.agent, call!.callId, { answer: 'allow' })
  await t.settle()
  expect(ran).toEqual([{ door: 'front' }])
  expect(resultOf(await items(), 'run')?.output).toEqual([{ type: 'text', text: 'open' }])
})

test('what a tool declares secret shows neither in the script nor in its call', async () => {
  const { items } = await open([
    callTool('list', 'list_functions', { names: [door.name] }),
    script(
      `const o = { "code": 'it\\'s 1234', door: "front" }; return await functions.${door.name}(o)`,
    ),
  ])
  const all = await items()
  const sight = sightOver(Known.NONE, all)
  const shown = all.map((item) => shownItem(item, sight))
  expect(JSON.stringify(all)).toContain('1234')
  expect(JSON.stringify(shown)).not.toContain('1234')
  expect(functions(shown)[0]?.input).toEqual({ code: HIDDEN, door: 'front' })
  // What is not declared stays readable.
  expect(JSON.stringify(shown.find((i) => i.kind === 'tool_call' && i.callId === 'run'))).toContain(
    'front',
  )
})

test('a conversation keeps the way it was opened with, and one is asked for by name', async () => {
  const { t } = await open([])
  const made = await t.wica.agents.create('ada', { name: 'Direct', toolMode: 'fixed' })
  expect(made).toMatchObject({ ok: true, value: { toolMode: 'fixed' } })
})

let n = 0
const at = '2026-12-30T10:00:00.000Z'
const item = (body: Record<string, unknown>) => ({ id: `i${++n}`, at, ...body }) as Item
const text = (words: string) => [{ type: 'text', text: words }]
const byBob = { wake: { kind: 'person', someone: { personId: 'bob' } } }
const running = [
  item({ kind: 'message', parts: text('Hello') }),
  item({ kind: 'text', text: 'Hi' }),
  item({ kind: 'message', parts: text('Do it'), meta: byBob }),
  item({ kind: 'tool_call', callId: 's', tool: RUN_SCRIPT, input: {}, mode: 'awaited' }),
  item({ kind: 'function_call', callId: 'f', within: 's', tool: 'notify', input: { text: 'Yo' } }),
  item({ kind: 'permission', callId: 'f', answer: 'allow', decidedBy: 'wica' }),
]
const answered = [...running, item({ kind: 'tool_result', callId: 'f', output: text('sent') })]
const ended = [...answered, item({ kind: 'tool_result', callId: 's', output: text('ok') })]

test('a call of a script is asked by whoever asked for the script', () => {
  expect(askedForCall(running, 'ada', 'f')).toEqual(['bob'])
  expect(waitsForCall(answered)).toBe(true)
  expect(waitsForCall(ended)).toBe(false)
})

test('a notification a script sends is told, and a rewrite lists the calls that ran', () => {
  expect(stretchesOf(ended).flatMap(({ said }) => said.filter((it) => it.notified))).toHaveLength(1)
  expect(ranCalls(ended, sightOver(Known.NONE, ended))).toEqual([
    '- notify {"text":"Yo"} returned: sent',
  ])
})

test('a compaction a script asks for stops before the script, on what the model read', () => {
  const next = [
    ...ended,
    item({ kind: 'text', text: 'Done' }),
    item({ kind: 'message', parts: text('Now shorten') }),
    item({ kind: 'tool_call', callId: 's2', tool: RUN_SCRIPT, input: {}, mode: 'awaited' }),
    item({
      kind: 'function_call',
      callId: 'c',
      within: 's2',
      tool: 'compact_conversation',
      input: {},
    }),
  ]
  const words = next.find((i) => i.kind === 'message' && JSON.stringify(i).includes('Now shorten'))
  expect(requestedRange(next, 'c')).toEqual({ from: next[0]!.id, to: words!.id })
  // The result of a call a script made is nothing the model read, so no range ends on it.
  expect(
    requestedRange([...running.slice(0, 4), ...answered.slice(4), next.at(-2)!], 's2')?.to,
  ).toBe(running[3]!.id)
})
