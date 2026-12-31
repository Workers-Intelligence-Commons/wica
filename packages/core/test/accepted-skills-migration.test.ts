// A Wica whose last migration is 0057 opens with every skill it had given (ADR 0082): the text of
// that moment counts as accepted for one that someone else wrote, and what its author writes later
// waits, while one of the agent's own person has nothing to accept. One that nobody shares with that
// person any more leaves instead: they were never shown what its author wrote since.

import { expect, setDefaultTimeout, test } from 'bun:test'
import { acceptAsNow, grantStore } from '../src/grants/adapters/store.ts'
import { type Rows, upgraded } from './fixtures/older-wica.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

const at = Date.UTC(2026, 11, 1)
const skill = (id: string, owner: string | null) => ({
  id,
  name: id,
  description: `For ${id}.`,
  body: `The text of ${id}.`,
  owner_person_id: owner,
  created_at: at,
  updated_at: at,
})
const every = (agent_id: string, skills: number) => ({
  agent_id,
  connectors: 0,
  machines: 0,
  skills,
  models: 0,
})
/** Bob's skills that reach Ada, each by another way, and those that do not any more. */
const SHARED = ['by-crew', 'by-role', 'helper', 'public']
const ENDED = ['by-ended-role', 'withdrawn']
const access = (skill_id: string, to: object) => ({
  skill_id,
  person_id: null,
  organization_id: null,
  level: 'use',
  given_at: at,
  ...to,
})
const role = (organization_id: string, until: number) => ({
  organization_id,
  person_id: 'ada',
  role: 'member',
  until,
  set_at: at,
})
const HELD: Rows = {
  people: [
    { id: 'ada', name: 'Ada', created_at: at },
    { id: 'bob', name: 'Bob', created_at: at },
  ],
  organizations: ['crew', 'lab', 'past'].map((id) => ({ id, name: id, created_at: at })),
  rooms: [
    { id: 'garden', person_id: 'ada' },
    { id: 'taxes', person_id: 'ada' },
    { id: 'his', person_id: 'bob' },
    { id: 'unclaimed', person_id: null },
  ],
  memberships: [{ organization_id: 'crew', person_id: 'ada', role: 'member' }],
  temporary_roles: [role('lab', Date.UTC(2126, 0, 1)), role('past', at + 1)],
  skills: [
    skill('hers', 'ada'),
    skill('everyones', null),
    ...[...SHARED, ...ENDED].map((id) => skill(id, 'bob')),
  ],
  skill_access: [
    access('helper', { person_id: 'ada' }),
    access('by-crew', { organization_id: 'crew' }),
    access('by-role', { organization_id: 'lab' }),
    access('by-ended-role', { organization_id: 'past' }),
    access('public', {}),
  ],
  agent_every: [every('garden', 0), every('taxes', 1), every('his', 0), every('unclaimed', 0)],
  agent_skills: [
    ...['hers', 'everyones', ...SHARED, ...ENDED].map((skill_id) => ({
      agent_id: 'garden',
      skill_id,
    })),
    { agent_id: 'taxes', skill_id: 'helper' },
    { agent_id: 'taxes', skill_id: 'withdrawn' },
    { agent_id: 'his', skill_id: 'withdrawn' },
    { agent_id: 'unclaimed', skill_id: 'helper' },
  ],
}
const accepted = (ids: readonly string[]) => ({
  ok: true as const,
  value: new Map(
    ids.map((id) => [id, { name: id, description: `For ${id}.`, body: `The text of ${id}.` }]),
  ),
})

for (const [dialect, open] of Object.entries(upgraded)) {
  test(`the skills given before the update keep their text on ${dialect}`, async () => {
    const { db, query, close } = await open(HELD, 57)
    const grants = grantStore(db)
    await query(`UPDATE skills SET body = 'Another text.'`)
    expect(await grants.accepted('garden')).toEqual(accepted(SHARED))
    expect(await grants.accepted('taxes')).toEqual(accepted(['helper']))
    // Nobody accepts for a person who is not known yet, and nothing of theirs is lost.
    for (const agent of ['his', 'unclaimed'])
      expect(await grants.accepted(agent)).toEqual(accepted([]))
    expect(await grants.newer(['garden', 'taxes', 'his'])).toEqual({
      ok: true,
      value: new Map([
        ['garden', SHARED],
        ['taxes', ['helper']],
      ]),
    })
    const given = await grants.of(['garden', 'taxes', 'his', 'unclaimed'])
    if (!given.ok) throw new Error('unread')
    expect(given.value.get('garden')?.skill).toEqual([...SHARED, 'everyones', 'hers'].toSorted())
    expect(given.value.get('taxes')).toMatchObject({ skill: null, shared: ['helper'] })
    expect(given.value.get('his')?.skill).toEqual(['withdrawn'])
    expect(given.value.get('unclaimed')?.skill).toEqual(['helper'])
    await close()
  })

  test(`the skills an older place of a person had given keep their text on ${dialect}`, async () => {
    const { db, query, close } = await open({ ...HELD, agent_skills: [] }, 57)
    for (const id of ['hers', 'everyones', ...SHARED, ...ENDED])
      await query(`INSERT INTO agent_skills (agent_id, skill_id) VALUES ('garden', '${id}')`)
    await acceptAsNow(db, 'garden', new Date())
    const grants = grantStore(db)
    expect(await grants.accepted('garden')).toEqual(accepted(SHARED))
    const given = await grants.of(['garden'])
    expect(given.ok && given.value.get('garden')?.skill).toEqual(
      [...SHARED, 'everyones', 'hers'].toSorted(),
    )
    await close()
  })
}
