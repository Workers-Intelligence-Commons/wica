// A demonstration of what Wicamarades do without asking (ADR 0084), with invented French content: a
// Wica in memory with one Wicamarade on each answer. The demonstration model answers, no provider is
// called and nothing leaves the computer.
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
  const said = JSON.stringify(request.view.findLast((entry) => entry.kind === 'message') ?? '')
  if (/efface/iu.test(said)) return use('use_wica_tool', { tool: 'delete_skill', input: { skill } })
  if (/permission/iu.test(said))
    return use('propose_change', { tool: 'set_permission', input: { answer: 'yolo' } })
  if (/note/iu.test(said)) return use('write_note', { text: 'Rappeler le plombier lundi' })
  return [{ type: 'text', text: 'Dis-moi « note », « efface » ou « permission ».' }]
}

const wica = await startDemoWica('single-person', Number(process.env['PORT'] ?? 0), {
  delayMs: 25,
  script,
})
const opened = await fetch(wica.launch, { redirect: 'manual' })
const cookie = opened.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ')
const call = async <A>(method: string, path: string, body: object) => {
  const answer = await fetch(`${wica.url}${path}`, {
    method,
    headers: { cookie, origin: wica.url, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`)
  return (await answer.json().catch(() => ({}))) as A
}

await call('POST', '/api/me/setup', {})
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

for (const [name, answer] of [
  ['Celui qui demande', 'ask'],
  ['Celui qui fonce', 'yolo'],
  ['Celui qui n’a pas le droit', 'no'],
  ['Celui qui suit', null],
] as const) {
  const { id } = await call<{ id: string }>('POST', '/api/agents', { name })
  await call('PUT', `/api/agents/${id}/grants`, { connectors: [calendar.id] })
  // Set beside the API, so that the first YOLO someone turns on here still warns them.
  if (answer !== null) await wica.permissions.set({ kind: 'agent', agentId: id }, {}, answer)
  if (answer === 'yolo')
    await call('PUT', `/api/agents/${id}/permissions`, { service: calendar.id, answer: 'ask' })
  await call('POST', `/api/conversations/${id}/messages`, {
    parts: [{ type: 'text', text: 'Prends une note pour le plombier' }],
  })
}
console.log(`READY ${wica.launch}`)
