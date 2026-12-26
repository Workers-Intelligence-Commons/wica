// The engine in a process of its own, as each platform with processes starts it (ADR 0072): from
// the sources on Bun, and from the built program on Node, which Compose runs.

import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { processScripts } from '@workers-intelligence-commons/wica/platform/scripts'
import { scriptsConformance } from '../../wica/src/scripts/conformance.ts'
import type { Scripts } from '../../wica/src/scripts/port.ts'
import { startScriptProcess } from '../src/index.ts'

const program = fileURLToPath(new URL('./program.ts', import.meta.url))
const out = await mkdtemp(join(tmpdir(), 'wica-script-process-'))
afterAll(() => rm(out, { recursive: true, force: true }))
const built = await Bun.build({ entrypoints: [program], target: 'node', outdir: out })
if (!built.success) throw new AggregateError(built.logs, 'the program did not build')

const onBun = [process.execPath, program]
const onNode = ['node', join(out, 'program.js')]
// `node` is found by its name here, so its folder is given in full: the process has no PATH.
onNode[0] = Bun.which('node') ?? 'node'

const engine = (command: readonly string[]) => async () =>
  processScripts({ start: () => startScriptProcess(command), computeMs: 3_000 })

scriptsConformance({
  'a process of Bun': { open: engine(onBun), stopped: true },
  'a process of Node': { open: engine(onNode), stopped: true },
})

const once = (scripts: Scripts, source: string) =>
  scripts.run({ source, at: 0, remembered: 'null', exchanges: [] }, async (calls) =>
    calls.map(() => ({ ok: true, value: '1' })),
  )

const says = (text: string) =>
  processScripts({
    start: () =>
      startScriptProcess([process.execPath, '-e', `process.stdout.write(${JSON.stringify(text)})`]),
  })

/** A process that asks for one call after the other, each time it gets a reply. */
const asks = (index: string) =>
  processScripts({
    start: () =>
      startScriptProcess([
        process.execPath,
        '-e',
        `let i = 0
         process.stdin.on('data', () => console.log(JSON.stringify({ calls: [{ index: ${index}, name: 'send', input: '{}' }] })))`,
      ]),
  })

describe('the process of a script', () => {
  test("has none of Wica's environment", async () => {
    process.env.WICA_TEST_SECRET = 'a secret of Wica'
    const child = startScriptProcess([
      process.execPath,
      '-e',
      'process.stdout.write(JSON.stringify(Object.keys(process.env)))',
    ])
    let said = ''
    child.read((text) => (said += text))
    await child.ended
    delete process.env.WICA_TEST_SECRET
    expect(JSON.parse(said)).not.toContain('WICA_TEST_SECRET')
    expect(JSON.parse(said)).not.toContain('PATH')
  })

  test('is gone once its script was stopped, whatever it was doing', async () => {
    const started: ReturnType<typeof startScriptProcess>[] = []
    const scripts = processScripts({
      start: () => {
        const child = startScriptProcess(onBun)
        started.push(child)
        return child
      },
      computeMs: 1_000,
    })
    const end = await once(scripts, 'const s = "a".repeat(5e6)\nfor (;;) s.indexOf("b")')
    expect(end).toMatchObject({ type: 'failed', failure: { kind: 'time' } })
    expect(started).toHaveLength(1)
    await started[0]?.ended
  })

  test('is not believed when it says something else than what a script may', async () => {
    for (const text of [
      '{"calls":[{"index":0,"name":"a","input":"{}"}]}\n{"end":{"type":"returned","value":"1"}}\n',
      'not JSON\n',
      '{"end":{"type":"returned","value":{"wake":true}}}\n',
      '{"calls":[{"index":0,"name":{},"input":"{}"}]}\n',
      '{"calls":[]}\n',
      '{"calls":[{"index":0,"name":"a","input":"not JSON"}]}\n',
    ])
      expect(await once(says(text), 'return 1')).toMatchObject({
        type: 'failed',
        failure: { kind: 'engine' },
      })
  })

  test('is held to the calls a run may make', async () => {
    let made = 0
    for (const index of ['i++', '0', '-1 - i++']) {
      made = 0
      const end = await asks(index).run(
        { source: 'return 1', at: 0, remembered: 'null', exchanges: [] },
        async (calls) => ((made += calls.length), calls.map(() => ({ ok: true, value: '1' }))),
      )
      expect(end).toMatchObject({ type: 'failed', failure: { kind: 'engine' } })
      expect(made).toBeLessThanOrEqual(50)
    }
  })

  test('ends with its place given back when its calls cannot be answered', async () => {
    const scripts = processScripts({ start: () => startScriptProcess(onBun), alive: 1 })
    const run = { source: 'return await tools.x()', at: 0, remembered: 'null', exchanges: [] }
    const end = await scripts.run(run, () => Promise.reject(new Error('gone')))
    expect(end).toMatchObject({ type: 'failed', failure: { kind: 'engine' } })
    expect(await once(scripts, 'return 1')).toMatchObject({ type: 'returned' })
  })

  test('lets slow calls of some wait without holding the others, within a number of processes', async () => {
    let now = 0
    let most = 0
    const scripts = processScripts({
      computing: 1,
      alive: 3,
      start: () => {
        const child = startScriptProcess(onBun)
        most = Math.max(most, ++now)
        return { ...child, kill: () => (now--, child.kill()) }
      },
    })
    const { promise: slow, resolve: release } = Promise.withResolvers<void>()
    const waits = [1, 2].map(() =>
      scripts.run(
        { source: 'return await tools.x()', at: 0, remembered: 'null', exchanges: [] },
        async () => {
          await slow
          return [{ ok: true, value: '2' }]
        },
      ),
    )
    const ends = await Promise.all(Array.from({ length: 4 }, () => once(scripts, 'return 1')))
    expect(ends.every((it) => it.type === 'returned')).toBe(true)
    release()
    expect(await Promise.all(waits)).toEqual([1, 2].map(() => ({ type: 'returned', value: '2' })))
    expect(most).toBe(3)
  })
})
