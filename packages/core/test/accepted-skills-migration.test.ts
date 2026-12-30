// A Wica whose last migration is 0057 opens with every skill it had given (ADR 0082): the text of
// that moment counts as accepted for one that someone else wrote, and what its author writes later
// waits, while one of the agent's own person has nothing to accept.

import { expect, setDefaultTimeout, test } from 'bun:test'
import { grantStore } from '../src/grants/adapters/store.ts'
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
const HELD: Rows = {
  people: [
    { id: 'ada', name: 'Ada', created_at: at },
    { id: 'bob', name: 'Bob', created_at: at },
  ],
  rooms: [
    { id: 'garden', person_id: 'ada' },
    { id: 'taxes', person_id: 'ada' },
    { id: 'his', person_id: 'bob' },
  ],
  skills: [skill('hers', 'ada'), skill('helper', 'bob'), skill('everyones', null)],
  agent_every: [every('garden', 0), every('taxes', 1), every('his', 0)],
  agent_skills: [
    { agent_id: 'garden', skill_id: 'hers' },
    { agent_id: 'garden', skill_id: 'helper' },
    { agent_id: 'garden', skill_id: 'everyones' },
    { agent_id: 'taxes', skill_id: 'helper' },
    { agent_id: 'his', skill_id: 'helper' },
  ],
}

for (const [dialect, open] of Object.entries(upgraded))
  test(`the skills given before the update keep their text on ${dialect}`, async () => {
    const { db, query, close } = await open(HELD, 57)
    const grants = grantStore(db)
    const text = { name: 'helper', description: 'For helper.', body: 'The text of helper.' }
    const theirs = { ok: true as const, value: new Map([['helper', text]]) }
    await query(`UPDATE skills SET body = 'Another text.'`)
    for (const agent of ['garden', 'taxes']) expect(await grants.accepted(agent)).toEqual(theirs)
    expect(await grants.accepted('his')).toEqual({ ok: true, value: new Map() })
    expect(await grants.newer(['garden', 'taxes', 'his'])).toEqual({
      ok: true,
      value: new Map([
        ['garden', ['helper']],
        ['taxes', ['helper']],
      ]),
    })
    const given = await grants.of(['garden', 'taxes'])
    expect(given.ok && given.value.get('garden')?.skill).toEqual(['everyones', 'helper', 'hers'])
    expect(given.ok && given.value.get('taxes')).toMatchObject({ skill: null, shared: ['helper'] })
    await close()
  })
