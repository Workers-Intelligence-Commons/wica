// A Wica whose providers are invented, for the tests of what is spent (ADR 0088): each call is
// answered here, with the tokens it says it took, and nothing leaves the computer. The same people
// are on one server, over each database, and apart as on Cloudflare.

import type { PostgresDatabase, SqliteDatabase } from '../../src/storage.ts'
import { openLink } from './guests.ts'
import { chatText, json, responsesText } from '../models/fake-net.ts'
import { createInstanceSettings, DEFAULT_SETTINGS } from '../../src/settings/settings.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import type { WicaPorts } from '../../src/options.ts'
import type { Settings } from '../../src/settings/port.ts'
import { accessEndedThrough } from '../../src/platform/cloudflare.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { arrive } from './signed-in.ts'
import type { Answer, Person } from './two-people.ts'
import { whole } from './whole-wica.ts'
import { cloudflareLikeWica } from './wica-apart.ts'
import { closed } from '../auth/fake-sign-in.ts'

const MASTER_KEY = environmentMasterKey({
  current: btoa(String.fromCharCode(...new Uint8Array(32).fill(9))),
})

/** What each call of the invented providers costs: 10,000 tokens read and 1,000 written. */
export const READ = 10_000
export const WRITTEN = 1_000
/** A model whose provider says its prices: $1 a million tokens read and $5 written. */
export const PRICED = 'openai/gpt-6.1-terra'
export const PRICED_COST = 0.015
export const HOUSE = 'https://house.test/v1'
export const SEARCH = 'https://search.test/v1'

/** What the invented providers were asked, and how they answer. */
export type Providers = {
  readonly calls: { readonly url: string; readonly body: Record<string, unknown> }[]
  /** Awaited before each answer of a model; absent, it comes at once. */
  before?: (call: { readonly url: string }) => Promise<unknown>
  /** Answers a model in place of the usual reply. */
  answer?: (body: Record<string, unknown>) => Response | undefined
  /** Answers the voice in place of the usual words and sound. */
  voice?: (url: string) => Response | undefined
}

/** A reply of the Responses API that calls a tool. */
export const callsTool = (tool: string, input: unknown): Response =>
  new Response(
    `data: ${JSON.stringify({
      type: 'response.completed',
      response: {
        output: [
          {
            type: 'function_call',
            id: 'fc_1',
            call_id: crypto.randomUUID(),
            name: tool,
            arguments: JSON.stringify(input),
          },
        ],
        usage,
      },
    })}\n\n`,
    { headers: { 'content-type': 'text/event-stream' } },
  )

const usage = { input_tokens: READ, output_tokens: WRITTEN }

function providers(): { net: Providers; fetch: typeof fetch } {
  const net: Providers = { calls: [] }
  const paid = async (url: string, body: Record<string, unknown>) => {
    net.calls.push({ url, body })
    await net.before?.({ url })
    if (url.endsWith('/embeddings'))
      return json({
        data: (body.input as string[]).map((_, index) => ({ index, embedding: [1, index] })),
        usage: { prompt_tokens: 500, total_tokens: 500 },
      })
    return (
      net.answer?.(body) ??
      (url.endsWith('/chat/completions') ? chatText('Hello.') : responsesText('Hello.', usage))
    )
  }
  const voiced = async (request: Request) => {
    const { url } = request
    if (url.includes('/audio/voices')) return json({ data: [{ id: 'anne', languages: ['fr'] }] })
    const speech = url.endsWith('/speech')
    const form = speech ? null : await request.formData()
    net.calls.push({ url, body: form === null ? await request.json() : Object.fromEntries(form) })
    await net.before?.({ url })
    return (
      net.voice?.(url) ??
      json(speech ? { audio_data: btoa('sound') } : { text: ' Water the beans. ', usage: {} })
    )
  }
  const answer = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    const { url } = request
    if (request.method === 'POST' && /\/(responses|chat\/completions|embeddings)$/u.test(url))
      return paid(url, (await request.json()) as Record<string, unknown>)
    if (url.includes('/audio/')) return voiced(request)
    if (url.endsWith('/models')) return json({ data: [{ id: 'gpt-6.1-terra' }, { id: 'house' }] })
    if (url.endsWith('/usage')) return json({})
    throw new TypeError(`nothing answers ${request.method} ${url}`)
  }
  return { net, fetch: answer as typeof fetch }
}

export type SpendingWorld = {
  readonly net: Providers
  readonly ports: WicaPorts
  readonly db: PostgresDatabase | SqliteDatabase
  /** Ada's Wicamarade. */
  readonly agent: string
  readonly as: (person: string, method: string, path: string, body?: unknown) => Promise<Answer>
  /** Sends bytes, and gives back what a sound's answer says. */
  readonly sends: (
    person: string,
    path: string,
    body: Uint8Array<ArrayBuffer> | string,
    type?: string,
  ) => Promise<{
    readonly status: number
    readonly type: string
    readonly parts: string | null
    readonly text: string
  }>
  /** Opens a link in the browser of `person`, who is a stranger when nobody signed in there. */
  readonly opens: (person: string, token: string) => Promise<Answer>
  /** Every answer given to anyone so far, as text. */
  readonly answers: readonly string[]
  readonly settle: () => Promise<unknown>
  readonly close: () => Promise<void>
}

const now = () => new Date()

/** Writes settings of the instance before it first starts. */
async function set({ settings: store, secrets }: WicaPorts, values: Partial<Settings>) {
  const settings = createInstanceSettings({
    store,
    secrets: createSecrets({ store: secrets, masterKey: MASTER_KEY, now }),
    now,
  })
  for (const name of Object.keys(values) as (keyof Settings)[])
    await settings.change(name, () => values[name])
}

export type WorldOptions = {
  readonly settings?: Partial<Settings>
  /** A Wica one person runs on their computer. */
  readonly local?: true
}

async function made(
  options: WorldOptions,
  open: (net: typeof fetch) => Promise<{
    readonly ports: WicaPorts
    readonly db: PostgresDatabase | SqliteDatabase
    readonly fetch: (request: Request) => Response | Promise<Response>
    readonly settle: () => Promise<unknown>
    readonly close: () => Promise<void>
  }>,
): Promise<SpendingWorld> {
  const { net, fetch } = providers()
  const platform = globalThis.fetch
  globalThis.fetch = fetch
  const t = await open(fetch)
  const headers = new Map<string, Record<string, string>>()
  const answers: string[] = []
  const answered = async (response: Response): Promise<Answer> => {
    const text = await response.text()
    answers.push(text)
    return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
  }
  const as = async (person: string, method: string, path: string, body?: unknown) => {
    if (!headers.has(person)) headers.set(person, await arrive(t.ports.auth, person))
    const response = await t.fetch(
      new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...headers.get(person),
          'content-type': 'application/json',
          origin: 'http://localhost',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    return answered(response)
  }
  const sends: SpendingWorld['sends'] = async (person, path, body, type) => {
    if (!headers.has(person)) headers.set(person, await arrive(t.ports.auth, person))
    const response = await t.fetch(
      new Request(`http://localhost${path}`, {
        method: 'POST',
        headers: {
          ...headers.get(person),
          origin: 'http://localhost',
          'content-type': type ?? (typeof body === 'string' ? 'application/json' : 'text/plain'),
          'content-length': String(typeof body === 'string' ? body.length : body.byteLength),
        },
        body,
      }),
    )
    const text = await response.text()
    answers.push(text)
    return {
      status: response.status,
      type: response.headers.get('content-type') ?? '',
      parts: response.headers.get('x-wica-parts'),
      text,
    }
  }
  const opens = async (person: string, token: string) => {
    const response = await t.fetch(openLink('http://localhost', token, headers.get(person)))
    const [cookie] = response.headers.getSetCookie()
    if (cookie !== undefined) headers.set(person, { cookie: cookie.split(';')[0]! })
    return answered(response)
  }
  const { body } = await as('ada', 'POST', '/api/agents', { name: 'Money' })
  if (body.id === undefined) throw new Error(JSON.stringify(body))
  return {
    net,
    ports: t.ports,
    db: t.db,
    agent: (body as { id: string }).id,
    as,
    sends,
    opens,
    answers,
    settle: t.settle,
    async close() {
      await t.settle()
      globalThis.fetch = platform
      await t.close()
    },
  }
}

const people = async (ports: WicaPorts) => {
  const at = new Date()
  for (const id of ['ada', 'bob'])
    if (!(await ports.auth.people.get(id)).ok) throw new Error('no storage')
    else await ports.auth.people.create({ id, name: id, at }).catch(() => undefined)
  await ports.orgs.setInstanceAdmin('ada', true)
  await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at })
  await ports.orgs.setMember('acme', { personId: 'ada', role: 'owner' })
  await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
}

const oneServer = (on: 'sqlite' | 'postgres') => (options: WorldOptions) =>
  made(options, async (modelFetch) => {
    const t = await whole({
      on,
      modelFetch,
      noModel: true,
      ...(options.local ? { alone: true } : {}),
      // As the server reads it from the settings.
      ...(options.settings?.limits === undefined
        ? {}
        : { guestDailyMessages: options.settings.limits.guestDailyMessages }),
      before: (ports) => set(ports, options.settings ?? {}),
    })
    return { ...t, fetch: (request) => t.wica.app.fetch(request) }
  })

const apart = (options: WorldOptions) =>
  made(options, async () => {
    const wica = await cloudflareLikeWica({ kind: 'sign-in', signIn: closed }, null, async (db) => {
      const ports = sqlitePorts(db)
      await people(ports)
      await set(ports, options.settings ?? {})
    })
    return {
      ...wica,
      // As the Worker has them: it tells the object of whoever loses their access.
      ports: sqlitePorts(wica.db, {}, accessEndedThrough(wica.forward)),
      fetch: (request) => wica.front.fetch(request),
    }
  })

export const spendingWorlds = {
  'one server on SQLite': oneServer('sqlite'),
  'one server on Postgres': oneServer('postgres'),
  'each person apart, as on Cloudflare': apart,
} as const

/**
 * Opens each world once before the tests, which then keep the usual limit of time. The first Postgres
 * of a process compiles its engine and runs every migration, which takes longer than that limit on a
 * busy computer.
 */
export const WARM_UP_MS = 60_000
export async function warmUp(): Promise<void> {
  // oxlint-disable-next-line no-await-in-loop -- Each one puts its own `fetch` in place.
  for (const world of Object.values(spendingWorlds)) await (await world({})).close()
}

export const WAYS = DEFAULT_SETTINGS.providers
export type { Person }
