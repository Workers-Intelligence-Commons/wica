// A demonstration of what Wicamarades do without asking (ADR 0084), with invented French content: a
// Wica in memory with one Wicamarade on each answer, and two people: Ada, who has them, and Bob, with
// whom she shares one, and who shares one of his with her (ADR 0082). The demonstration model answers,
// no provider is called and nothing leaves the computer. It prints how each one comes in.
//
//   bun run build && PORT=4233 bun scripts/permissions-demo.ts     # in apps/web
//
// In a room, write « note » for a note, « efface » for something erased for ever, and « permission »
// for a change of permission the Wicamarade proposes.

import { CALENDAR_URL } from '../../../packages/core/test/connectors/apps-server.ts'
import type { DemoScript } from '../test/e2e/demo-model.ts'
import { startDemoWica } from '../test/e2e/wica.ts'

let calls = 0
let skill = ''

const use = (tool: string, input: object) => [
  { type: 'tool_call' as const, callId: `demo-${++calls}`, tool, input },
]

const script: DemoScript = (request) => {
  const last = request.view.at(-1)
  if (last?.kind === 'tool_result') {
    const text = JSON.stringify(last)
    return [
      {
        type: 'text',
        text: /not allow|refus/iu.test(text)
          ? 'Je n’ai pas le droit de le faire, donc je n’ai rien changé.'
          : 'C’est fait.',
      },
    ]
  }
  const said = JSON.stringify(
    request.view.findLast((entry) => entry.kind === 'message' || entry.kind === 'agent_message') ??
      '',
  )
  if (/efface/iu.test(said)) return use('use_wica_tool', { tool: 'delete_skill', input: { skill } })
  if (/permission/iu.test(said))
    return use('propose_change', { tool: 'set_permission', input: { answer: 'yolo' } })
  if (/note/iu.test(said)) return use('write_note', { text: 'Rappeler le plombier lundi' })
  return [{ type: 'text', text: 'Dis-moi « note », « efface » ou « permission ».' }]
}

const wica = await startDemoWica('accounts', Number(process.env['PORT'] ?? 0), {
  delayMs: 25,
  script,
})
const PASSWORD = 'des bateaux de papier'

/** Makes the account of someone, and gives what calls Wica as them. */
async function arrives(name: string) {
  const cookies = new Map<string, string>()
  const call = async <A>(method: string, path: string, body?: object) => {
    const answer = await fetch(`${wica.url}${path}`, {
      method,
      headers: {
        cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
        origin: wica.url,
        'content-type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    for (const cookie of answer.headers.getSetCookie()) {
      const [key = '', ...value] = cookie.split(';')[0]?.split('=') ?? []
      cookies.set(key, value.join('='))
    }
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`)
    return (await answer.json().catch(() => ({}))) as A
  }
  const email = `${name.toLowerCase()}@example.org`
  await wica.auth.signUp.invite({ email, invitedBy: null, invitedAt: new Date() })
  await call('POST', '/auth/wica/password/create', { name, email, password: PASSWORD })
  await call('POST', '/api/me/setup', {})
  const { id } = await call<{ id: string }>('GET', '/api/me')
  return { id, email, call }
}

const ada = await arrives('Ada')
await wica.orgs.setInstanceAdmin(ada.id, true)
const bob = await arrives('Bob')
const { call } = ada
const calendar = await call<{ id: string }>('POST', '/api/connectors', {
  name: 'agenda',
  url: CALENDAR_URL,
})
const made = await call<{ id: string }>('POST', '/api/skills', {
  name: 'brouillon',
  description: 'Un brouillon à effacer.',
  body: 'Rien.',
})
skill = made.id
await call('POST', '/auth/api-keys', { name: 'Script du jardin', unasked: 'pending' })

let shared = ''
for (const [name, answer] of [
  ['Celui qui demande', 'ask'],
  ['Celui qui fonce', 'yolo'],
  ['Celui qui n’a pas le droit', 'no'],
  ['Celui qui suit', null],
] as const) {
  const { id } = await call<{ id: string }>('POST', '/api/agents', { name })
  if (answer === null) shared = id
  await call('PUT', `/api/agents/${id}/grants`, { connectors: [calendar.id] })
  // Set beside the API, so that the first YOLO someone turns on here still warns them.
  if (answer !== null) await wica.permissions.set({ kind: 'agent', agentId: id }, {}, answer)
  if (answer === 'yolo')
    await call('PUT', `/api/agents/${id}/permissions`, { service: calendar.id, answer: 'ask' })
  await call('POST', `/api/conversations/${id}/messages`, {
    parts: [{ type: 'text', text: 'Prends une note pour le plombier' }],
  })
}
const giving = (id: string) => ({ with: { kind: 'person', id }, level: 'use' })
await call('PUT', `/api/access/agent/${shared}`, giving(bob.id))
const { id: his } = await bob.call<{ id: string }>('POST', '/api/agents', { name: 'Celui de Bob' })
await bob.call('PUT', `/api/access/agent/${his}`, giving(ada.id))
await bob.call('POST', `/api/conversations/${shared}/messages`, {
  parts: [{ type: 'text', text: 'Bonjour, c’est Bob.' }],
})
for (const { email } of [ada, bob]) console.log(`${email} / ${PASSWORD}`)
console.log(`READY ${wica.url}/sign-in`)
