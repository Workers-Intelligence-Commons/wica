// A Wiconseil in a real browser (ADR 0107) where not everyone answers: one asks a permission, one
// fails. The card can be made without them and names them, a late answer is still read, and the one
// that failed answers once resumed.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import type { DemoScript } from '../e2e/demo-model.ts'
import { api, everyday, SIZES, sizeWords } from './everyday.ts'
import { press } from './ready.ts'

setDefaultTimeout(120_000)

const named = new Map<string, string>()
let fails = true
let calls = 0
const script: DemoScript = (request) => {
  const [channel, seat] = request.conversationId.split(':')
  if (channel === undefined || seat === undefined) return null
  const last = request.view.at(-1)
  if (last?.kind === 'tool_result' || last?.kind === 'tool_outcome')
    return [{ type: 'text', text: 'Blue hides the dust.' }]
  if (JSON.stringify(request.view.slice(-3)).includes('Write the card of this Wiconseil'))
    return [
      {
        type: 'text',
        text: '## They agree\n\n- The door needs paint.\n\n## They do not\n\n- On the colour.',
      },
    ]
  const who = named.get(seat)
  if (who === 'Budget' && fails) throw new Error('an invented failure')
  if (who === 'Kitchen')
    return [
      { type: 'tool_call', callId: `door-${++calls}`, tool: 'write_note', input: { text: 'door' } },
    ]
  return [{ type: 'text', text: 'Green, like the shutters.' }]
}

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('wiconseil', { script })
})
afterAll(() => t?.stop())

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    const button = (name: string | RegExp) => page.getByRole('button', { name })
    const row = (name: string) =>
      page
        .getByRole('list', { name: 'Each answer' })
        .getByRole('listitem')
        .filter({ has: page.getByText(name, { exact: true }) })

    beforeAll(async () => {
      fails = true
      ;({ context, page } = await t.open(size))
      // Each size has its own, since a person has one Wicamarade of a name.
      for (const { id } of (await api<{ agents: { id: string }[] }>(page, 'GET', '/api/agents'))
        .agents)
        await api(page, 'DELETE', `/api/conversations/${id}`)
      const agents: string[] = []
      for (const name of ['Garden', 'Kitchen', 'Budget']) {
        const { id } = await api(page, 'POST', '/api/agents', { name })
        named.set(id, name)
        agents.push(id)
      }
      const { id } = await api(page, 'POST', '/api/wiconseils', {
        question: 'What colour for the door?',
        agents,
        action: crypto.randomUUID(),
      })
      await page.goto(`${t.wica.url}/c/${id}`)
    })
    afterAll(() => context?.close())

    test('the card is made without those who did not answer, and names them', async () => {
      await row('Kitchen').getByText('Waits for you').waitFor()
      await row('Budget').getByText('Could not answer').waitFor()
      await page.getByText('1 of 3 has answered.').waitFor()
      await page.getByText(/^Or do not wait: Garden writes it now/u).waitFor()
      expect(await t.problems(page, size, 'waits')).toEqual([])
      await press(button('Make the card now'))
      await page.getByText('The door needs paint.').waitFor()
      await page.getByText('Without Kitchen and Budget, who had not answered.').waitFor()
      expect(await t.problems(page, size, 'card')).toEqual([])
    })

    test('the one that asked, then the one that failed, answer after the card', async () => {
      await press(row('Kitchen').getByRole('button', { name: 'Allow once' }))
      await press(button('Read the answer of Kitchen, Answered after the card'))
      await row('Kitchen').getByText('Blue hides the dust.').waitFor()
      fails = false
      await press(row('Budget').getByRole('button', { name: 'Resume' }))
      await row('Budget').getByText('Answered after the card').waitFor()
      // The card stays as it was written.
      await page.getByText('Without Kitchen and Budget, who had not answered.').waitFor()
    })
  })
