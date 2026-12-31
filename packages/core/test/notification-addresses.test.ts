// An email address a person gives for their notifications receives nothing but a confirmation
// until its owner opens the link in it, so nobody can make Wica write to someone else's inbox.

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import type { Email } from '../src/email/port.ts'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

let wica: RunningWica
let cookie: string
const outbox: Email[] = []

const asPerson = (path: string, init: RequestInit = {}) =>
  fetch(`${wica.url}${path}`, {
    redirect: 'manual',
    ...init,
    headers: { cookie, 'content-type': 'application/json', ...init.headers },
  })

beforeAll(async () => {
  // Each message makes the agent ask the person a question, which notifies them.
  wica = await startSinglePersonWica(
    (request, n) =>
      request.view.at(-1)?.kind === 'message'
        ? callTool(`q${n}`, 'ask_user', { kind: 'text', question: 'Which year?' })
        : reply('Noted.'),
    { outbox },
  )
  cookie = await wica.launch()
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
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
  await asPerson(`/api/conversations/${id}/messages`, {
    method: 'POST',
    body: JSON.stringify({ parts: [{ type: 'text', text: 'Go.' }] }),
  })
  await wica.settle()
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

test('an address removed and given again waits for the link it already has', async () => {
  outbox.length = 0
  await save([target('carol@example.org')])
  expect(outbox).toHaveLength(1)
  expect((await save([])).status).toBe(204)
  expect((await save([target('carol@example.org')])).status).toBe(204)
  expect(outbox).toHaveLength(1)
  // The first link still confirms it.
  const link = new URL(/https?:\/\/\S+/.exec(outbox[0]!.text)![0])
  await asPerson(`${link.pathname}${link.search}`)
  expect(await shown()).toEqual([target('carol@example.org', { confirmed: true })])
})

test('a person has Wica send a few confirmations a day, to a few targets', async () => {
  outbox.length = 0
  // ada, bob and carol had theirs today; two more go out, the next is refused.
  expect((await save([target('dan@example.org'), target('eve@example.org')])).status).toBe(204)
  const refused = await save([target('fay@example.org')])
  expect(refused.status).toBe(429)
  expect(((await refused.json()) as { error: string }).error).toBe('DailyLimitReached')
  expect(outbox.map((e) => e.to)).toEqual(['dan@example.org', 'eve@example.org'])
  // A request cannot hand Wica a clean record of what it sent.
  const forged = await asPerson('/api/settings/notifications', {
    method: 'PUT',
    body: JSON.stringify({
      targets: [target('gus@example.org')],
      quietHours: null,
      confirmationsSent: [],
    }),
  })
  expect(forged.status).toBe(429)
  expect(
    JSON.stringify(await (await asPerson('/api/settings/notifications')).json()),
  ).not.toContain('confirmationsSent')
  const many = Array.from({ length: 11 }, (_, n) => target(`h${n}@example.org`))
  expect((await save(many)).status).toBe(400)
})

const ntfy = (server: string) => ({ channel: 'ntfy', server, topic: 'news', minimum: 'low' })

test('a notification server is a web address', async () => {
  expect((await save([ntfy('file:///etc/passwd')])).status).toBe(400)
  expect((await save([ntfy('not an address')])).status).toBe(400)
  // A web address passes the reading; this server then refuses ntfy, which it does not send on.
  expect((await save([ntfy('https://ntfy.sh')])).status).toBe(404)
})
