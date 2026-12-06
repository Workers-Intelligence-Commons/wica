// An email address a person gives for their notifications receives nothing but a confirmation
// until its owner opens the link in it, so nobody can make the hub write to someone else's inbox.

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import type { Email } from '../src/email/port.ts'
import { type RunningHub, startSinglePersonHub } from './fixtures/hub.ts'

let hub: RunningHub
let cookie: string
const outbox: Email[] = []

const asPerson = (path: string, init: RequestInit = {}) =>
  fetch(`${hub.url}${path}`, {
    redirect: 'manual',
    ...init,
    headers: { cookie, 'content-type': 'application/json', ...init.headers },
  })

beforeAll(async () => {
  // Each message makes the agent ask the person a question, which notifies them.
  hub = await startSinglePersonHub(
    (request, n) =>
      request.view.at(-1)?.kind === 'message'
        ? callTool(`q${n}`, 'ask_user', { kind: 'text', question: 'Which year?' })
        : reply('Noted.'),
    { outbox },
  )
  cookie = await hub.launch()
})

afterAll(async () => {
  await hub.settle()
  await hub.stop()
})

const target = (address: string, extra: object = {}) => ({
  channel: 'email',
  address,
  minimum: 'low',
  ...extra,
})
const save = (targets: object[]) =>
  asPerson('/api/settings/notifications', {
    method: 'PUT',
    body: JSON.stringify({ targets, quietHours: null }),
  })
const shown = async () =>
  ((await (await asPerson('/api/settings/notifications')).json()) as { targets: object[] }).targets
/** Has an agent named `name` ask the person a question, which notifies them. */
async function notify(name: string) {
  const created = await asPerson('/api/agents', { method: 'POST', body: JSON.stringify({ name }) })
  const { id } = (await created.json()) as { id: string }
  await asPerson(`/api/agents/${id}/messages`, {
    method: 'POST',
    body: JSON.stringify({ parts: [{ type: 'text', text: 'Go.' }] }),
  })
  await hub.settle()
}

test('an address waits for its link, then receives the notifications', async () => {
  // A target that claims to be confirmed is not believed.
  expect(
    (
      await save([
        target('ada@example.org', {
          confirmed: true,
          confirmation: { state: 'confirmed', at: 'x' },
        }),
      ])
    ).status,
  ).toBe(204)
  expect(outbox.map((e) => [e.to, e.subject])).toEqual([
    ['ada@example.org', 'Confirm your address for notifications'],
  ])
  expect(await shown()).toEqual([target('ada@example.org', { confirmed: false })])
  expect(JSON.stringify(await shown())).not.toContain('tokenHash')
  await notify('Before')
  expect(outbox).toHaveLength(1)

  const link = new URL(/https?:\/\/\S+/.exec(outbox[0]!.text)![0])
  const wrong = await asPerson(`${link.pathname}?token=local.wrong`)
  expect(wrong.headers.get('location')).toBe('/settings/notifications?error=UnknownConfirmation')
  const opened = await asPerson(`${link.pathname}${link.search}`)
  expect([opened.status, opened.headers.get('location')]).toEqual([
    303,
    '/settings/notifications?confirmed=ada%40example.org',
  ])
  expect(await shown()).toEqual([target('ada@example.org', { confirmed: true })])
  // The link works once.
  const again = await asPerson(`${link.pathname}${link.search}`)
  expect(again.headers.get('location')).toBe('/settings/notifications?error=UnknownConfirmation')

  await notify('After')
  expect(outbox.map((e) => e.subject)).toEqual([
    'Confirm your address for notifications',
    'After asks you',
  ])
  // Saved again, a confirmed address stays so, and receives no new confirmation.
  expect((await save([target('ada@example.org')])).status).toBe(204)
  expect(await shown()).toEqual([target('ada@example.org', { confirmed: true })])
  expect(outbox).toHaveLength(2)
})

test('a link opened by someone else, signed in as another person, confirms nothing', async () => {
  outbox.length = 0
  await save([target('bob@example.org')])
  const link = new URL(/https?:\/\/\S+/.exec(outbox[0]!.text)![0])
  const token = link.searchParams.get('token') ?? ''
  expect(token.startsWith('local.')).toBe(true)
  const forged = await asPerson(
    `${link.pathname}?token=${encodeURIComponent(`someone.${token.slice('local.'.length)}`)}`,
  )
  expect(forged.headers.get('location')).toBe('/settings/notifications?error=UnknownConfirmation')
  expect(await shown()).toEqual([target('bob@example.org', { confirmed: false })])
})
