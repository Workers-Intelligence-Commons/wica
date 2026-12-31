// The question a person answers when they give a key to a program (ADR 0056) is asked whenever the
// key could send messages or set timers, however narrow its rights are.

import { expect, test } from 'bun:test'
import { ACTIONS, asPerson, type Principal } from '../../src/authz/port.ts'
import { callerOfProgram } from '../../src/services.ts'
import { Refusal } from '../../src/services/port.ts'
import { knowing } from '../../src/known-rows.ts'
import { whole } from '../fixtures/whole-wica.ts'

test('a key that may send or wake asks whether it does so alone, and no other key asks', async () => {
  const t = await whole()
  await knowing(t.db, { keys: { k: 'ada' } })
  const asked: string[] = []
  for (const right of ['wica', 'agents', ...ACTIONS]) {
    const input = { name: 'Script', rights: [right] }
    const proposal = await t.wica.services.proposal('ada', 'create_api_key', input)
    if (proposal instanceof Refusal) throw new Error(`${right}: ${proposal.reason}`)
    const asks = proposal.fields?.some(({ name }) => name === 'unasked') === true
    // What the same rights really let a program do, once nothing asks the person.
    const program: Principal = {
      kind: 'person',
      personId: 'ada',
      credential: 'api-key',
      rights: ['conversation.see', right],
      program: 'key:k',
    }
    await t.wica.services.byPerson(asPerson('ada'), 'set_permission', {
      level: 'program',
      id: 'key:k',
      answer: 'yolo',
    })
    const acts: boolean[] = []
    for (const [name, given] of [
      ['send_to_conversation', { conversation: t.agent, text: 'Hi' }],
      ['set_agent_timer', { agent: t.agent, note: 'Hi', inMinutes: 60 }],
    ] as const) {
      const call = callerOfProgram(program, `${right}-${name}`)
      acts.push((await t.wica.services.call(call, name, given)).type === 'done')
    }
    expect([right, asks]).toEqual([right, acts.includes(true)])
    if (asks) asked.push(right)
  }
  expect(asked).toEqual(['wica', 'agents', 'conversation.talk', 'agent.manage'])
  await t.settle()
  await t.close()
})
