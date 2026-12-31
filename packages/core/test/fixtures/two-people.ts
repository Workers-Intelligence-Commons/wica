// Two people and more on one Wica, by the API a browser uses (ADR 0082): on one server, and with each
// person's agents apart as on Cloudflare. Ada administers it and owns Acme, where Bob is a member;
// Dora is nobody to either.

import { expect } from 'bun:test'
import type { ModelRequest, ScriptMode } from '@workers-intelligence-commons/harness'
import { callTool, reply, type scriptedModel } from '@workers-intelligence-commons/testing'
import { STAY_SILENT } from '@workers-intelligence-commons/wica-client/api'
import { directory } from '../auth/fake-sign-in.ts'
import { hashToken } from '../../src/auth/tokens.ts'
import type { WicaPorts } from '../../src/options.ts'
import { createInstanceSettings } from '../../src/platform/settings.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { arrive } from './signed-in.ts'
import { whole } from './whole-wica.ts'
import { cloudflareLikeWica } from './wica-apart.ts'

type Script = Parameters<typeof scriptedModel>[0]
export type Person = 'ada' | 'bob' | 'dora'
export type Level = 'see' | 'use' | 'manage'
export type Answer = { readonly status: number; readonly body: Record<string, unknown> }

/** A Wica that serves the three people, whether their agents live together or apart. */
export type World = {
  readonly fetch: (request: Request) => Response | Promise<Response>
  readonly ports: WicaPorts
  /** Ada's Wicamarade. */
  readonly agent: string
  /** Moves the clock, then does what is due. */
  readonly later: (minutes: number) => Promise<void>
  readonly settle: () => Promise<unknown>
  /** Starts the server again over what it kept; absent where agents live apart. */
  readonly restart?: () => void
  /** What only agents apart have: requests between their objects, which may fail, and alarms. */
  readonly apart?: Pick<
    Awaited<ReturnType<typeof cloudflareLikeWica>>,
    'failing' | 'alarm' | 'lastAlarm' | 'later'
  >
  readonly close: () => Promise<void>
}

/** A directory says who is in Acme by its group of sales, from before the server first starts. */
async function withDirectory({ settings: store }: WicaPorts) {
  const settings = createInstanceSettings({ store, now: () => new Date() })
  const groups = { sales: { organization: 'acme', role: 'member' } } as const
  const tokenHash = await hashToken('directory-token')
  await settings.change('scim', () => ({ tokenHash, groups }))
}

const oneServer =
  (on: 'sqlite' | 'postgres') =>
  async (
    script: Script = () => reply('Noted.'),
    reach?: typeof fetch,
    turnScripts?: ScriptMode,
  ): Promise<World> => {
    const t = await whole({
      script,
      signIn: directory,
      on,
      ...(reach ? { connectorFetch: reach } : {}),
      ...(turnScripts ? { turnScripts } : {}),
    })
    await withDirectory(t.ports)
    let { wica } = t
    return {
      ...t,
      fetch: (request) => wica.app.fetch(request),
      restart: () => void (wica = t.started()),
      async later(minutes) {
        t.later(minutes)
        expect(await wica.agents.tick()).toMatchObject({ ok: true })
        await t.settle()
      },
    }
  }

/**
 * The two ways a Wica holds them, with what its agents' model says, what answers Connectors, and what
 * runs the scripts agents call their tools from.
 */
export const composed: Readonly<
  Record<
    string,
    (script?: Script, reach?: typeof fetch, turnScripts?: ScriptMode) => Promise<World>
  >
> = {
  'one server': oneServer('sqlite'),
  async 'each person apart, as on Cloudflare'(script = () => reply('Noted.'), reach, turnScripts) {
    // There the Connectors are reached by the `fetch` of the platform itself.
    const platform = globalThis.fetch
    if (reach) globalThis.fetch = reach
    const wica = await cloudflareLikeWica(
      { kind: 'sign-in', signIn: directory },
      script,
      (db) => withDirectory(sqlitePorts(db)),
      turnScripts,
    )
    const ports = sqlitePorts(wica.db)
    const at = new Date()
    for (const id of ['ada', 'bob']) await ports.auth.people.create({ id, name: id, at })
    await ports.orgs.setInstanceAdmin('ada', true)
    await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at })
    await ports.orgs.setMember('acme', { personId: 'ada', role: 'owner' })
    await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
    const made = await wica.front.request('http://localhost/api/agents', {
      method: 'POST',
      headers: {
        ...(await arrive(ports.auth, 'ada')),
        'content-type': 'application/json',
        origin: 'http://localhost',
      },
      body: JSON.stringify({ name: 'Vie perso' }),
    })
    const { id: agent } = (await made.json()) as { id: string }
    return {
      ...wica,
      apart: wica,
      async close() {
        globalThis.fetch = platform
        await wica.close()
      },
      fetch: (request) => wica.front.fetch(request),
      ports,
      agent,
      async later(minutes) {
        wica.later(minutes * 60_000)
        await wica.alarm('ada')
        await wica.settle()
      },
    }
  },
}

/** The same with a server on Postgres too, for what each storage keeps in its own way. */
export const everywhere = { ...composed, 'one server on Postgres': oneServer('postgres') }

/** A message whose answer fails. */
export const FAILS = 'The model fails here.'

/** A message with these words is answered with them before the call it asks for. */
export const FIRST_SAYS = 'Let me see to it.'

const asks = /^CALL (\S+) (.*)$/su

/**
 * A model that makes the call someone writes to it, as `CALL <tool> <input>`, then says what came of
 * it: what an agent does for whoever talks to it, at its most obedient.
 */
export function obedient({ view, tools }: ModelRequest) {
  const last = view.findLast(
    (it) =>
      it.kind === 'message' ||
      it.kind === 'agent_message' ||
      it.kind === 'context' ||
      it.kind === 'tool_result' ||
      it.kind === 'tool_outcome',
  )
  if (last === undefined || !('kind' in last)) return reply('Noted.')
  const parts = 'parts' in last ? last.parts : 'output' in last ? last.output : []
  const said = parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
  if (said.includes(FAILS)) return { error: 'The model failed.' }
  if (last.kind === 'tool_result' || last.kind === 'tool_outcome') return reply(`Got: ${said}`)
  // A timer and a check say what they are for after their own words.
  const asked = asks.exec(said.slice(Math.max(0, said.indexOf('CALL '))))
  const has = (name: string) => tools.some((tool) => tool.name === name)
  if (asked === null)
    return last.kind === 'agent_message' && has(STAY_SILENT)
      ? callTool(crypto.randomUUID(), STAY_SILENT, {})
      : reply('Noted.')
  const [, tool = '', input = ''] = asked
  const given = JSON.parse(input.replace(/\.$/u, '')) as unknown
  const call = has(tool)
    ? callTool(crypto.randomUUID(), tool, given)
    : callTool(crypto.randomUUID(), 'use_wica_tool', { tool, input: given })
  return said.includes(FIRST_SAYS) ? [...reply(FIRST_SAYS), ...call] : call
}
