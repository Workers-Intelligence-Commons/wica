// ADR 0069: an agent made with a context is born in a conversation of its own, where it writes its
// instructions; the person then finds it in a conversation that starts with them.

import { expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { asPerson } from '../../src/authz/port.ts'
import { whole } from '../fixtures/whole-wica.ts'

const CONTEXT = 'Michel runs a bakery alone and wants someone for the paperwork.'
const WRITTEN = 'I look after the paperwork of Michel, in few words.'
const FIRST_WORD = 'Hello Michel, shall we start with the invoices?'

const view = (request: ModelRequest | undefined) => JSON.stringify(request?.view ?? [])

test('an agent writes its instructions at its birth, and starts its first conversation with them', async () => {
  const births: ModelRequest[] = []
  const talks: ModelRequest[] = []
  const t = await whole({
    script: (request) => {
      const birth = request.instructions.includes('This is your birth:')
      ;(birth ? births : talks).push(request)
      const last = request.view.at(-1)
      if (birth)
        return last?.kind === 'context'
          ? callTool('w', 'save_note', { path: 'own/general.md', text: WRITTEN })
          : reply(FIRST_WORD)
      return last?.kind === 'message'
        ? callTool('l', 'load_skill', { name: 'your-notes' })
        : reply('Noted.')
    },
  })
  try {
    const ada = asPerson('ada')
    const made = (await t.wica.services.byPerson(ada, 'create_agent', {
      name: 'Fournil',
      context: CONTEXT,
    })) as { id: string }
    await t.settle()
    expect(births).toHaveLength(2)
    expect(births[0]?.instructions).toStartWith('You are Fournil, a Wicamarade')
    expect(view(births[0])).toContain(CONTEXT)

    await t.wica.services.byPerson(ada, 'send_to_conversation', {
      conversation: made.id,
      text: 'yes, the flour mill',
    })
    await t.settle()
    const first = talks[0]
    expect(first?.instructions).toStartWith('You are Fournil, a Wicamarade')
    expect(first?.instructions).toContain('- your-notes: ')
    expect(first?.instructions).toContain('- your-instructions: ')
    // It has what it wrote and what it said, which "yes" answers, and not the birth itself.
    expect(view(first)).toContain(WRITTEN)
    expect(view(first)).toContain(FIRST_WORD)
    expect(view(first)).not.toContain(CONTEXT)
    expect(view(talks[1])).toContain('One subject, one note')

    // The next message goes on in the same conversation.
    await t.wica.services.byPerson(ada, 'send_to_conversation', {
      conversation: made.id,
      text: 'and the electricity',
    })
    await t.settle()
    expect(view(talks.at(-1))).toContain('yes, the flour mill')
  } finally {
    await t.close()
  }
})
