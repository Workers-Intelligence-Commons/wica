// A check stopped, put back, paused, resumed, answered and restarted at random moments of its runs,
// by two servers over one storage (ADR 0072): no call is made twice, and the check is never lost.
//
//   WICA_STOPS_SEEDS=500 bun test test/agents/stops.test.ts    # more of them, or
//   WICA_STOPS_SEED=17 bun test test/agents/stops.test.ts      # the one that failed

import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { type ModelRequest, toolsFromPromise } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import type { CheckView, RequestView } from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import type { Scripts } from '../../src/scripts/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { scriptsHere } from '../scripts/engine.ts'

setDefaultTimeout(120_000)
const ada = asPerson('ada')

/** Numbers from 0 to 1 that `seed` alone decides. */
const numbersFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Makes four calls that act, one after a wait for the person, and says which one ended unknown. */
const SCRIPT = `const run = Date.now()
const lost = []
const act = async (tool, n) => {
  try { await tools[tool]({ run, n }) } catch (e) { lost.push({ n, why: e.message }) }
}
await act('send', 1)
await tools.look({}).catch(() => {})
await Promise.all([act('send', 2), act('pay', 3)])
await act('send', 4)
return { wake: true, prompt: 'RUN ' + JSON.stringify({ run, lost }) + ' END' }`

type Act = { readonly run: number; readonly n: number }
type Ended = { readonly run: number; readonly lost: readonly { n: number; why: string }[] }

const tool = (name: string, readOnlyHint = false) => ({
  name,
  description: name,
  inputSchema: { type: 'object' },
  modes: ['awaited'] as const,
  annotations: { readOnlyHint },
})

/** An engine that dies with its server: what it was running never says anything more. */
const mortal = () => {
  const real = scriptsHere()
  let dead = false
  const scripts: Scripts = {
    run: (run, answer) =>
      new Promise((resolve) => {
        void real
          .run(run, async (batch) => {
            const replies = await answer(batch)
            return dead ? new Promise(() => {}) : replies
          })
          .then((end) => (dead ? undefined : resolve(end)))
      }),
  }
  return { scripts, die: () => void (dead = true) }
}

/** What one seed does, and what came of it. */
async function played(seed: number, on: 'sqlite' | 'postgres') {
  const next = numbersFrom(seed)
  const under = (most: number) => Math.floor(next() * most)
  const made: Act[] = []
  const requests: ModelRequest[] = []
  const engines = [mortal(), mortal()]
  const t: Whole = await whole({
    on,
    scripts: engines[0]!.scripts,
    tools: toolsFromPromise({
      list: () => [tool('send'), tool('pay'), tool('look', true)],
      run: async (request) => {
        const slow = next()
        if (slow < 0.5) await Bun.sleep(under(12))
        if (request.tool !== 'look') made.push(request.input as Act)
        await Bun.sleep(slow > 0.95 ? 1_300 : under(12))
        return { type: 'done', output: [{ type: 'text', text: 'ok' }] }
      },
    }),
    script: (request) => {
      requests.push(request)
      return JSON.stringify(request.view.at(-1)).includes('SET')
        ? callTool('call_1', 'set_check', { note: 'random', script: SCRIPT, every_minutes: 5 })
        : reply('Done.')
    },
  })
  const servers = [t.wica, t.started(engines[1]!.scripts)]
  const any = () => servers[under(servers.length)]!
  await t.wica.agents.setPermissionRules(
    'ada',
    ['send', 'look'].map((name) => ({ tool: name, answer: 'allow' })),
  )
  const asks = (name: string, input: object) => any().services.byPerson(ada, name, input)
  const listed = async () =>
    ((await asks('list_agent_timers', { agent: t.agent })) as { checks: CheckView[] }).checks
  await asks('send_to_conversation', { conversation: t.agent, text: 'SET' })
  while ((await listed()).length === 0) await Bun.sleep(1)
  const timer = (await listed())[0]!.id
  const named = { agent: t.agent, timer }
  const answerAll = async () => {
    const { requests: waiting } = (await asks('list_requests', {})) as { requests: RequestView[] }
    for (const { caller, callId } of waiting)
      await asks('answer_request', { caller, callId, decision: { answer: 'allow' } })
    return waiting.length
  }
  /** Waits until no run goes on; one of a server that died never ends, so this is not `settle`. */
  const quiet = async (): Promise<boolean> => {
    for (let i = 0; i < 80; i++) {
      await Bun.sleep(20)
      if (!(await listed()).some(({ state }) => state === 'running')) return true
    }
    return false
  }
  let crashes = 0
  const steps: Record<string, () => Promise<unknown>> = {
    stop: () => asks('cancel_agent_timer', named),
    'put back': () => asks('restore_agent_timer', named),
    'stop and put back': async () => {
      await asks('cancel_agent_timer', named)
      if (next() < 0.5) await Bun.sleep(under(20))
      await asks('restore_agent_timer', named)
    },
    pause: () => any().agents.setStopped('ada', t.agent, true),
    resume: () => any().agents.setStopped('ada', t.agent, false),
    interrupt: () => any().agents.interrupt('ada', t.agent),
    trash: () => any().agents.trash('ada', t.agent),
    'out of the trash': () => any().agents.restore('ada', t.agent),
    answer: answerAll,
    'answer again': answerAll,
    'time passes': async () => {
      t.later(1 + under(6))
      await any().agents.tick()
    },
    restart: async () => {
      // Three in a row would stop the check, as a script that ends its server does.
      if (++crashes > 2) return
      const which = under(2)
      engines[which]!.die()
      engines[which] = mortal()
      servers[which] = t.started(engines[which]!.scripts)
    },
  }
  const log: string[] = []
  const names = Object.keys(steps)
  for (let i = 0; i < 25; i++) {
    const name = names[under(names.length)]!
    log.push(name)
    const step = steps[name]!()
    // Some steps begin before the one before them ended.
    if (next() < 0.7) await step
    if (next() < 0.7) await Bun.sleep(under(25))
  }
  // Everything is let go on: the check then answers again, whatever happened to it.
  await Bun.sleep(50)
  await asks('restore_agent_timer', named)
  await t.wica.agents.restore('ada', t.agent)
  await t.wica.agents.setStopped('ada', t.agent, false)
  const from = Date.now()
  let check: CheckView | undefined
  for (let i = 0; i < 12; i++) {
    while ((await quiet()) && (await answerAll()) > 0);
    check = (await listed()).find(({ id }) => id === timer)
    if (check?.last && Date.parse(check.last.at) > from) break
    t.later(6)
    await any().agents.tick()
  }
  await quiet()
  await Bun.sleep(100)
  const read = requests.map((request) => JSON.stringify(request.view.at(-1)))
  const ended = read.flatMap((text) =>
    [...text.matchAll(/RUN (\{.*?\}) END/gu)].map(
      ([, json]) => JSON.parse(json!.replaceAll('\\"', '"')) as Ended,
    ),
  )
  await t.close()
  return { log, made, check, ended, read, from }
}

const key = ({ run, n }: Act) => `${run}/${n}`

for (const [on, count] of [
  ['sqlite', 12],
  ['postgres', 3],
] as const)
  describe(`a check stopped and put back at random moments, on ${on}`, () => {
    const only = process.env['WICA_STOPS_SEED']
    const seeds =
      only === undefined
        ? Array.from({ length: Number(process.env['WICA_STOPS_SEEDS'] ?? count) }, (_, i) => i + 1)
        : [Number(only)]
    for (const seed of seeds)
      test(`makes no call twice and is not lost (seed ${seed})`, async () => {
        const { log, made, check, ended, read, from } = await played(seed, on)
        const story = log.join(', ')
        expect([story, made.map(key).toSorted()]).toEqual([
          story,
          [...new Set(made.map(key))].toSorted(),
        ])
        expect([story, check?.state, check?.last?.answer]).toEqual([story, 'scheduled', 'yes'])
        expect(Date.parse(check!.last!.at)).toBeGreaterThan(from)
        const done = new Set(made.map(key))
        for (const { run, lost } of ended)
          for (const n of [1, 2, 3, 4]) {
            const why = lost.find((it) => it.n === n)?.why
            // A run says it made each call, or that nobody knows, and its agent then reads which.
            if (why === undefined) expect([story, done.has(key({ run, n }))]).toEqual([story, true])
            else {
              expect(why).toContain('may have acted')
              expect(read.find((it) => it.includes(`"run\\":${run}`))).toContain('Nobody knows')
            }
          }
      })
  })
