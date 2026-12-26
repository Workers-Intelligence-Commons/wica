import { fileURLToPath } from 'node:url'
import { Miniflare } from 'miniflare'
import { scriptsConformance } from '../../src/scripts/conformance.ts'
import type { Exchange, ScriptCall, ScriptEnd, Scripts } from '../../src/scripts/port.ts'
import { stopWithRun } from '../miniflare.ts'
import { scriptsHere, wasm } from './engine.ts'

type Worker = Awaited<ReturnType<Miniflare['getWorker']>>

let started: Promise<Worker> | undefined

async function start(): Promise<Worker> {
  const built = await Bun.build({
    entrypoints: [fileURLToPath(new URL('./worker.ts', import.meta.url))],
    target: 'browser',
    format: 'esm',
    external: ['quickjs.wasm'],
    conditions: ['workerd', 'worker', 'browser'],
  })
  const [output] = built.outputs
  if (!output) throw new AggregateError(built.logs, 'the Worker did not build')
  const miniflare = stopWithRun(
    new Miniflare({
      workers: [
        {
          config: {
            name: 'scripts',
            compatibilityDate: '2026-01-01',
            manifest: {
              mainModule: 'worker.js',
              modules: {
                'worker.js': { type: 'esm', contents: await output.text() },
                'quickjs.wasm': { type: 'wasm', contents: await wasm },
              },
            },
          },
        },
      ],
    }),
  )
  return miniflare.getWorker('scripts')
}

/** The engine in Cloudflare's runtime: each batch of replies goes in as a run that goes on. */
async function inWorker(): Promise<Scripts> {
  const worker = await (started ??= start())
  return {
    async run(run, answer) {
      let exchanges: readonly Exchange[] = run.exchanges
      for (;;) {
        const response = await worker.fetch('http://scripts/', {
          method: 'POST',
          body: JSON.stringify({ ...run, exchanges }),
        })
        const said = (await response.json()) as { calls: ScriptCall[] } | { end: ScriptEnd }
        if ('end' in said) return said.end
        const replies = await answer(said.calls)
        if (replies === null) return { type: 'paused' }
        exchanges = [
          ...exchanges,
          ...said.calls.map((call, i) => ({
            ...call,
            reply: replies[i] ?? { ok: false as const, message: 'no reply' },
          })),
        ]
      }
    },
  }
}

scriptsConformance({
  bun: { open: async () => scriptsHere(), stopped: false },
  workerd: { open: inWorker, stopped: false },
})
