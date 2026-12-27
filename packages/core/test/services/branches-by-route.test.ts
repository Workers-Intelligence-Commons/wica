// ADR 0061 through Wica's routes, as the interface calls them: an edit leaves the earlier version
// as a branch, and the person shows either one.

import { expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { reply } from '@workers-intelligence-commons/testing'
import { signedIn } from '../fixtures/signed-in.ts'
import { whole } from '../fixtures/whole-wica.ts'

const lastText = (request: ModelRequest) => {
  const last = request.view.at(-1)
  if (!last || !('parts' in last)) return ''
  return last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
}

const message = (text: string) => ({ parts: [{ type: 'text', text }] })

test('an edit makes a branch, and the person shows the earlier version again', async () => {
  const t = await whole({ script: (request) => reply(`about: ${lastText(request)}`) })
  const cookie = await signedIn(t.ports.auth, 'ada')
  const json = { ...cookie, 'content-type': 'application/json' }
  const at = `/api/conversations/${t.agent}`
  const call = async (method: string, path: string, body?: unknown) => {
    const answer = await t.wica.app.request(`${at}${path}`, {
      method,
      headers: json,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> }
  }
  expect((await call('POST', '/messages', message('the peppers'))).status).toBe(200)
  await t.settle()
  const read = await call('GET', '/messages')
  const sent = (read.body.items as { id: string; kind: string }[]).find((i) => i.kind === 'message')
  expect(
    (await call('POST', '/rewrite', { itemId: sent?.id, ...message('the chillies') })).status,
  ).toBe(200)
  await t.settle()
  const after = await call('GET', '')
  expect(after.body).toMatchObject({
    journal: `${t.agent}~1`,
    branches: [{ journal: 1, parent: 0, at: 0 }],
    earlier: [],
  })
  const shown = await call('PUT', '/branch', { journal: t.agent })
  expect(shown.status).toBe(200)
  expect(shown.body).toMatchObject({ journal: t.agent })
  const unknown = await call('PUT', '/branch', { journal: `${t.agent}~9` })
  expect([unknown.status, unknown.body.error]).toEqual([404, 'UnknownBranch'])
  await t.settle()
  await t.close()
})
