// A conversation started for an organization spends for it, when the person's role lets them start
// work for it (ADR 0020, ADR 0023).

import { afterEach, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

let running: RunningWica | null = null
afterEach(async () => {
  await running?.settle()
  await running?.stop()
  running = null
})

test('a member starts a conversation for their organization, and a viewer or a stranger cannot', async () => {
  const wica = await startSinglePersonWica(() => reply('Noted.'))
  running = wica
  const cookie = await wica.launch()
  const client = createWicaClient({
    url: wica.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
  })
  const { orgs } = wica.ports
  // The one person of a local Wica administers it (ADR 0040); here they act as a person who does not.
  await orgs.forgetInstanceAdmin('local')
  for (const id of ['acme', 'globex', 'initech'])
    await orgs.createOrganization({ id, name: id, createdAt: new Date() })
  await orgs.setMember('acme', { personId: 'local', role: 'member' })
  await orgs.setMember('globex', { personId: 'local', role: 'viewer' })

  const started = await client.startConversation(undefined, 'acme')
  if (!started.ok) throw new Error(started.failure._tag)
  expect(started.value.organizationId).toBe('acme')
  const own = await client.startConversation()
  expect(own.ok && own.value.organizationId).toBeNull()
  for (const id of ['globex', 'initech']) {
    const refused = await client.startConversation(undefined, id)
    expect(refused.ok ? 'ok' : refused.failure._tag).toBe('NotAMember')
  }
})
