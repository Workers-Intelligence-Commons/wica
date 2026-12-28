import { knowing } from '../../src/known-rows.ts'
// Skills through the whole server (ADR 0004, 0020): people keep skills in the Agent Skills format
// with an owner and a visibility, and each agent receives, for each name, the skill closest to its
// person among those it may use; `create_skill` saves one once the person approves it.

import { expect, test } from 'bun:test'
import { callTool, reply, type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { upgradeWebSocket } from 'hono/bun'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { closestSkills, skillProblem } from '../../src/skills/skills.ts'
import type { Skill } from '../../src/skills/port.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { databases } from '../storage.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

const now = () => new Date()

async function setUp(script: Script) {
  const { db, close } = await databases.sqlite()
  await knowing(db, { people: ['ada', 'bob'] })
  const ports = sqlitePorts(db)
  const pending = new Set<Promise<unknown>>()
  const model = scriptedModel(script)
  let ids = 0
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', signIn: closed } },
    now,
    defaultModel: { id: 'scripted', port: model },
    quotas: { kind: 'none' },
    newId: () => `id-${++ids}`,
    background: (work) => {
      const tracked = work.catch(() => undefined).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: now() })

  /** A person signed in to the interface; returns how they call the API. */
  async function person(personId: string) {
    const at = now()
    await ports.auth.people.create({ id: personId, name: personId, at })
    const session = await signedIn(ports.auth, personId)
    return async (method: string, path: string, body?: unknown) => {
      const response = await wica.app.request(path, {
        method,
        headers: { ...session, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      return {
        status: response.status,
        body: text === '' ? null : (JSON.parse(text) as Record<string, unknown>),
      }
    }
  }

  return {
    wica,
    model,
    ports,
    person,
    async settle() {
      while (pending.size > 0) await Promise.all(pending)
    },
    async close() {
      await wica.close()
      await close()
    },
  }
}

const skill = (name: string, extra: object = {}) => ({
  name,
  description: `Use ${name} when it fits.`,
  body: `Steps of ${name}.`,
  ...extra,
})

test('skills follow the Agent Skills format', () => {
  expect(skillProblem({ name: 'review', description: 'Review code.', body: 'Read it.' })).toBeNull()
  expect(skillProblem({ name: 'Review!', description: 'x', body: 'y' })).toContain('`name`')
  expect(skillProblem({ name: 'review', description: '', body: 'y' })).toContain('`description`')
  expect(skillProblem({ name: 'review', description: 'x', body: '  ' })).toBe(
    'The instructions are empty.',
  )
})

const TO_ACME = { with: { kind: 'organization', id: 'acme' }, level: 'use' }
type Api = Awaited<ReturnType<Awaited<ReturnType<typeof setUp>>['person']>>
/** Saves a skill of the person and shares it with Acme. */
async function shareWithAcme(api: Api, body: object) {
  const made = await api('POST', '/api/skills', body)
  expect((await api('PUT', `/api/access/skill/${made.body?.['id']}`, TO_ACME)).status).toBe(204)
}

test('a person creates, edits and removes their skills; others see only what is shared with them', async () => {
  const t = await setUp(() => reply('Hi.'))
  await t.ports.orgs.setMember('acme', { personId: 'ada', role: 'admin' })
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const ada = await t.person('ada')
  const bob = await t.person('bob')
  const eve = await t.person('eve')

  const mine = await ada('POST', '/api/skills', skill('review'))
  expect(mine.status).toBe(201)
  expect(mine.body).toMatchObject({
    name: 'review',
    owner: { kind: 'person', id: 'ada' },
    visibility: { level: 'private' },
    manage: true,
  })
  expect((await ada('POST', '/api/skills', skill('review'))).status).toBe(409)
  expect((await ada('POST', '/api/skills', skill('Bad Name'))).body).toMatchObject({
    error: 'InvalidRequest',
  })

  // A member keeps their skills to themselves: sharing one with the organization, or giving it
  // one of its own, takes an admin of it (ADR 0040).
  const team = { ...skill('triage'), owner: { kind: 'organization', id: 'acme' } }
  const shared = await bob('POST', '/api/skills', skill('notes'))
  expect(shared.status).toBe(201)
  const path = `/api/access/skill/${shared.body?.['id']}`
  expect((await bob('PUT', path, TO_ACME)).status).toBe(403)
  expect((await bob('POST', '/api/skills', team)).status).toBe(403)
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'admin' })
  expect((await bob('PUT', path, TO_ACME)).status).toBe(204)
  expect((await ada('POST', '/api/skills', team)).status).toBe(201)
  const eves = await eve('POST', '/api/skills', skill('x'))
  expect((await eve('PUT', `/api/access/skill/${eves.body?.['id']}`, TO_ACME)).status).toBe(403)
  expect((await eve('DELETE', `/api/skills/${eves.body?.['id']}`)).status).toBe(204)

  const listed = (await ada('GET', '/api/skills')).body?.['skills'] as {
    name: string
    manage: boolean
  }[]
  expect(listed.map((s) => [s.name, s.manage])).toEqual([
    ['notes', false],
    ['review', true],
    ['triage', true],
  ])
  expect((await eve('GET', '/api/skills')).body).toEqual({ skills: [] })

  const notesId = shared.body?.['id'] as string
  expect((await ada('PATCH', `/api/skills/${notesId}`, { body: 'Mine now.' })).status).toBe(403)
  expect((await eve('DELETE', `/api/skills/${notesId}`)).status).toBe(404)
  const edited = await bob('PATCH', `/api/skills/${notesId}`, { body: 'Take notes.' })
  expect(edited.body).toMatchObject({ body: 'Take notes.', name: 'notes' })
  expect((await bob('PATCH', `/api/skills/${notesId}`, { name: 'No' })).status).toBe(400)
  expect((await bob('DELETE', `/api/skills/${notesId}`)).status).toBe(204)
  expect((await bob('DELETE', `/api/skills/${notesId}`)).status).toBe(404)
  await t.close()
})

const placed = (id: string, owner: Skill['placement']['owner'], ms = 0): Skill => ({
  id,
  name: 'review',
  description: id,
  body: id,
  placement: {
    owner,
    visibility:
      owner.kind === 'instance'
        ? { level: 'instance' }
        : owner.kind === 'organization'
          ? { level: 'organization', organizationId: owner.organizationId }
          : { level: 'private' },
  },
  createdBy: 'x',
  createdAt: new Date(ms),
  updatedAt: new Date(ms),
})

test('the closest skill of each name wins: the person, then the organizations, then the instance', () => {
  const instance = placed('instance', { kind: 'instance' })
  const team = placed('team', { kind: 'organization', organizationId: 'acme' }, 2)
  const olderTeam = placed('older-team', { kind: 'organization', organizationId: 'beta' }, 1)
  const own = placed('own', { kind: 'person', personId: 'ada' }, 3)
  expect(closestSkills([instance, team, own], 'ada').map((s) => s.id)).toEqual(['own'])
  expect(closestSkills([instance, team, olderTeam], 'ada').map((s) => s.id)).toEqual(['older-team'])
  expect(closestSkills([instance], 'ada').map((s) => s.id)).toEqual(['instance'])
})

const said = (request: ModelRequest | undefined) => JSON.stringify(request?.view ?? [])

test("an agent sees the skills its person may use, and loads one's instructions", async () => {
  const t = await setUp((request, n) =>
    n === 0 ? callTool('c1', 'load_skill', { name: 'review' }) : reply('Reviewed.'),
  )
  await t.ports.orgs.setMember('acme', { personId: 'ada', role: 'member' })
  // Sharing a skill with the organization takes an admin of it (ADR 0040).
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'admin' })
  const ada = await t.person('ada')
  const bob = await t.person('bob')
  await ada('POST', '/api/skills', { ...skill('review'), body: 'Read every line twice.' })
  await shareWithAcme(bob, skill('notes'))
  await bob('POST', '/api/skills', skill('secret-of-bob'))

  const agent = await t.wica.agents.create('ada', { name: 'Reviewer' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Review this.' }])
  await t.settle()
  const [first, second] = t.model.requests
  expect(first?.instructions).toContain('- notes: Use notes when it fits.')
  expect(first?.instructions).toContain('- review: Use review when it fits.')
  expect(first?.instructions).not.toContain('secret-of-bob')
  expect(first?.tools.map((tool) => tool.name)).toEqual(
    expect.arrayContaining(['load_skill', 'find_wica_tools']),
  )
  expect(said(second)).toContain('Read every line twice.')
  await t.close()
})

test('a skill the agent may no longer use does not load, though its conversation listed it', async () => {
  const hooks: { leave?: () => void } = {}
  const t = await setUp((request, n) => {
    if (n !== 0) return reply('Done.')
    // Ada leaves the organization after the conversation listed its skill.
    hooks.leave?.()
    return callTool('c1', 'load_skill', { name: 'notes' })
  })
  await t.ports.orgs.setMember('acme', { personId: 'ada', role: 'member' })
  // Sharing a skill with the organization takes an admin of it (ADR 0040).
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'admin' })
  await t.person('ada')
  const bob = await t.person('bob')
  await shareWithAcme(bob, { ...skill('notes'), body: 'The notes of Acme.' })
  let left: Promise<unknown> = Promise.resolve()
  hooks.leave = () => {
    left = t.ports.orgs.removeMember('acme', 'ada')
  }
  const agent = await t.wica.agents.create('ada', { name: 'Reader' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Read the notes.' }])
  await t.settle()
  await left
  const [first, second] = t.model.requests
  expect(first?.instructions).toContain('- notes: Use notes when it fits.')
  expect(said(second)).not.toContain('The notes of Acme.')
  expect(said(second)).toContain('removed')
  await t.close()
})

test('create_skill waits for the person, then saves a private skill', async () => {
  const t = await setUp((_request, n) =>
    n === 0
      ? callTool('c1', 'use_wica_tool', {
          tool: 'create_skill',
          input: {
            name: 'standup',
            description: 'Write the daily standup.',
            body: 'List yesterday, today and blockers.',
          },
        })
      : reply('Saved.'),
  )
  const ada = await t.person('ada')
  const agent = await t.wica.agents.create('ada', { name: 'Helper' })
  if (!agent.ok) throw new Error('no agent')
  await t.wica.agents.send('ada', agent.value.id, [{ type: 'text', text: 'Keep this as a skill.' }])
  await t.settle()
  expect((await ada('GET', '/api/skills')).body).toEqual({ skills: [] })

  await ada('POST', `/api/conversations/${agent.value.id}/decisions`, {
    callId: 'c1',
    decision: { answer: 'allow' },
  })
  await t.settle()
  expect((await ada('GET', '/api/skills')).body?.['skills']).toEqual([
    expect.objectContaining({
      name: 'standup',
      body: 'List yesterday, today and blockers.',
      visibility: { level: 'private' },
    }),
  ])
  expect(said(t.model.requests.at(-1))).toContain('standup')
  await t.close()
})
