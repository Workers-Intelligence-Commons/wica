// Wica as it runs on Cloudflare: the Worker that Wrangler builds from its own configuration, in
// Miniflare, with D1, the Durable Objects of the people and their alarms. What it stores is in a
// folder, so it can stop in the middle of something, all at once, and start again.

import { RUN_SCRIPT } from '@workers-intelligence-commons/wica-client/api'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  openResponsesCall,
  openResponsesMessage,
  openResponsesStream,
} from '@workers-intelligence-commons/testing'
import { drizzle } from 'drizzle-orm/d1'
import { migrate } from 'drizzle-orm/d1/migrator'
import { environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { createSecrets } from '../../src/secrets/secrets.ts'
import { startMiniflare } from '../miniflare.ts'
import { savedSettings } from './settings.ts'

const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
const MODEL = 'https://model.example.org/v1'
const OPENAI = 'https://api.openai.com/v1'
const ADDRESS = 'https://wica.example.org'

type Module = {
  readonly type: 'esm' | 'text' | 'wasm'
  readonly contents: string | Uint8Array<ArrayBuffer>
}

/** The modules Wrangler would upload. */
async function built(work: string): Promise<Record<string, Module>> {
  const out = join(work, 'worker')
  const assets = join(work, 'assets')
  mkdirSync(assets)
  const server = folder('../../../../apps/server')
  const run = Bun.spawn(
    [
      join(server, 'node_modules/.bin/wrangler'),
      'deploy',
      '--dry-run',
      '--config',
      folder('../../../../packaging/cloudflare/wrangler.jsonc'),
      '--assets',
      assets,
      '--outdir',
      out,
    ],
    {
      cwd: server,
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: work },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const said = (await new Response(run.stdout).text()) + (await new Response(run.stderr).text())
  if ((await run.exited) !== 0) throw new Error(`Wrangler did not build the Worker: ${said}`)
  const modules: Record<string, Module> = {}
  for (const name of readdirSync(out)) {
    const bytes = new Uint8Array(readFileSync(join(out, name)))
    const text = () => new TextDecoder().decode(bytes)
    if (name.endsWith('.js')) modules[name] = { type: 'esm', contents: text() }
    if (name.endsWith('.sql')) modules[name] = { type: 'text', contents: text() }
    if (name.endsWith('.wasm')) modules[name] = { type: 'wasm', contents: bytes }
  }
  return modules
}

/** What the model was last told, and whether that is what a tool answered. */
type Told = { readonly text: string; readonly fromTool: boolean }

type Asked = {
  readonly input: readonly Record<string, unknown>[]
  readonly tools?: readonly { readonly name: string }[]
}

function lastTold(body: Asked): Told {
  const last = body.input.findLast((it) => it.type === 'function_call_output' || it.role === 'user')
  const fromTool = last?.type === 'function_call_output'
  const content = fromTool ? last.output : last?.content
  const text = Array.isArray(content)
    ? content.map((part: { text?: string }) => part.text ?? '').join('')
    : String(content ?? '')
  return { text, fromTool }
}

/** The model of the tests: it makes the call it is told as `CALL <tool> <json>`, and says what came. */
function answer({ text, fromTool }: Told, tools: readonly string[]): Response {
  if (fromTool) return openResponsesStream([openResponsesMessage(`Got: ${text}`)])
  const asked = /CALL (\S+) (\{.*\})/su.exec(text)
  if (asked === null) return openResponsesStream([openResponsesMessage('Noted.')])
  const [, tool = '', given = ''] = asked
  const input: unknown = JSON.parse(given)
  // The agents of the real Worker call their tools from scripts (ADR 0104).
  const script = `return await functions[${JSON.stringify(tool)}](${JSON.stringify(input)})`
  const [name, args] = tools.includes(tool)
    ? [tool, input]
    : tools.includes(RUN_SCRIPT)
      ? [RUN_SCRIPT, { script }]
      : ['use_wica_tool', { tool, input }]
  return openResponsesStream([openResponsesCall(crypto.randomUUID(), name, args)])
}

const asItComes = async () => {}

/**
 * `openai` answers the models people pay for with a key of theirs; without it, nothing does.
 */
export async function wicaInMiniflare(
  openai?: (body: Record<string, unknown>) => Response | Promise<Response>,
) {
  const work = mkdtempSync(join(tmpdir(), 'wica-worker-'))
  const modules = await built(work)
  const mainModule = 'worker.js'
  /** Called with what the model is told; one that never answers holds the turn there. */
  let hearing: (told: Told) => Promise<void> = asItComes
  let stopped = Promise.withResolvers<void>()
  const open = () =>
    startMiniflare({
      resourcePersistencePath: join(work, 'kept'),
      workers: [
        {
          config: {
            name: 'wica',
            compatibilityDate: '2026-12-01',
            compatibilityFlags: ['nodejs_compat'],
            manifest: { mainModule, modules },
            exports: {
              PersonObject: { type: 'durable-object', storage: 'sqlite' },
              MachineObject: { type: 'durable-object', storage: 'sqlite' },
            },
            env: {
              DB: { type: 'd1', id: 'wica' },
              FILES: { type: 'r2', name: 'wica-files' },
              PEOPLE: { type: 'durable-object', worker: 'wica', exportName: 'PersonObject' },
              MACHINES: { type: 'durable-object', worker: 'wica', exportName: 'MachineObject' },
              WICA_URL: { type: 'text', value: ADDRESS },
              WICA_SIGN_IN: { type: 'text', value: 'wica' },
              WICA_MASTER_KEY: { type: 'text', value: MASTER_KEY },
            },
          },
          dev: {
            // Nothing leaves this computer: the model answers here, and no other address does.
            outboundService: {
              type: 'fetcher',
              async handler(request) {
                if (openai && request.url === `${OPENAI}/models`)
                  return Response.json({ data: [{ id: 'gpt-6.1-terra' }] }) as never
                if (openai && request.url === `${OPENAI}/responses`)
                  return (await openai((await request.json()) as Record<string, unknown>)) as never
                if (!request.url.startsWith(MODEL))
                  return new Response(null, { status: 404 }) as never
                const body = (await request.json()) as Asked
                const told = lastTold(body)
                await hearing(told)
                return answer(
                  told,
                  (body.tools ?? []).map(({ name }) => name),
                ) as never
              },
            },
          },
        },
      ],
    })
  let miniflare = open()
  const portsNow = async () => {
    const d1 = (await miniflare.getD1Database('DB')) as unknown as Parameters<typeof drizzle>[0]
    return { db: drizzle(d1), ports: sqlitePorts(drizzle(d1)) }
  }
  const { db, ports } = await portsNow()
  await migrate(db, { migrationsFolder: folder('../../migrations/sqlite') })
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: MASTER_KEY }),
    now: () => new Date(),
  })
  await savedSettings(ports.settings, secrets, {
    model: {
      baseUrl: MODEL,
      model: 'scripted',
      prices: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      apiKey: 'of-the-tests',
    },
  })
  return {
    ports,
    hears: (next: typeof hearing) => void (hearing = next),
    async fetch(
      path: string,
      init: { method: string; headers: Record<string, string>; body?: string },
    ) {
      const worker = await miniflare.getWorker('wica')
      const answered = await worker.fetch(`${ADDRESS}${path}`, init)
      return { status: answered.status, text: await answered.text() }
    },
    /** Resolves once the processes that ran when it was asked are gone. */
    gone: () => stopped.promise,
    /** Ends every process of Cloudflare at once, then starts them again on what they had stored. */
    async cut() {
      const ended = miniflare.dispose()
      // Miniflare ends the processes first, then waits for the answers they had asked for.
      await Bun.sleep(1500)
      stopped.resolve()
      stopped = Promise.withResolvers()
      await ended
      miniflare = open()
      await miniflare.ready
    },
    async close() {
      await miniflare.dispose()
      rmSync(work, { recursive: true, force: true })
    },
  }
}
