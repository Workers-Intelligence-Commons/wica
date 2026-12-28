// What the person reads and can press when a Wicamarade waits for them (ADR 0056).

import { describe, expect, test } from 'bun:test'
import type { Wait, WicaClient } from '@workers-intelligence-commons/wica-client'
import { renderToStaticMarkup } from 'react-dom/server'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { Approval, WaitSheet } = await import('../src/conversation/Question.tsx')
const { secretText } = await import('../src/conversation/Once.tsx')
const { WicaProvider } = await import('@workers-intelligence-commons/wica-react')

const nothing = async () => undefined
const sheet = (wait: Wait, asker: 'Wicamarade' | 'program' = 'Wicamarade', input: unknown = {}) =>
  renderToStaticMarkup(
    // The sheet asks Wica nothing until the person presses a button.
    <WicaProvider client={{} as WicaClient}>
      <WaitSheet
        from="Vie perso asks you"
        asker={asker}
        tool="connect_service"
        input={input}
        wait={wait}
        onAnswer={nothing}
        onSignIn={nothing}
        onModelSignIn={() => {}}
      />
    </WicaProvider>,
  )
/** The buttons of a sheet, by their words. */
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gsu)].map(([, inside]) =>
    (inside ?? '').replaceAll(/<[^>]+>/gu, ''),
  )
const reds = (html: string) => html.match(/wic-btn-primary/gu)?.length ?? 0

describe('a proposed change of what is allowed', () => {
  const proposal = { for: 'proposal', says: 'Make Bob an administrator of Acme.' } as const

  test('says what changes, why and when it ends, and is accepted or refused there', () => {
    const html = sheet({ ...proposal, why: 'Bob replaces you.', until: '2026-12-24T18:30:00.000Z' })
    expect(html).toContain('Make Bob an administrator of Acme.')
    expect(html).toContain('Bob replaces you.')
    expect(html).toContain('It ends by itself on 24 December 2026')
    expect(buttons(html)).toContain('Accept')
    expect(buttons(html).some((words) => words.startsWith('Refuse'))).toBe(true)
    expect(reds(html)).toBe(1)
  })

  test('says that it lasts when nothing ends it', () => {
    expect(sheet(proposal)).toContain('It lasts until you change it.')
  })
})

describe('an agreement that also gives what it connects', () => {
  test('offers both ways, the whole request first in red and connecting alone quiet', () => {
    const html = sheet({
      for: 'agreement',
      joint: { both: 'Connect and give it to Vie perso', alone: 'Only connect' },
    })
    const words = buttons(html)
    expect(words.slice(0, 2)).toEqual(['Connect and give it to Vie perso', 'Only connect'])
    expect(reds(html)).toBe(1)
    // One red, one ink (Refuse), and connecting alone quiet, so that a person finds the usual answer.
    expect(html.match(/wic-btn-ink/gu)?.length ?? 0).toBe(1)
    expect(html.match(/wic-btn-quiet/gu)?.length ?? 0).toBeGreaterThanOrEqual(1)
  })
})

/** The sheet of a call the person may allow for good, with or without a change that goes with it. */
const approval = (joint?: { both: string; alone: string }) =>
  renderToStaticMarkup(
    <WicaProvider client={{} as WicaClient}>
      <Approval
        tool="write_note"
        input={{ text: 'Seeds' }}
        joint={joint}
        always={{ named: 'Write note', onAlways: nothing }}
        onDecide={nothing}
      />
    </WicaProvider>,
  )

describe('a call the person may allow for good', () => {
  test('on a phone, keeps its other ways behind one menu after the one red Allow and the ink Refuse', () => {
    // A page drawn outside a browser has the width of a phone.
    const html = approval()
    // Allow and Refuse come first, so that a tall request keeps both in sight on a phone; the
    // browser checks name what is allowed in the menu, and on the button of a wider screen.
    expect(buttons(html)).toEqual(['Allow', 'Refuse', 'More'])
    expect(reds(html)).toBe(1)
    expect(html.match(/wic-btn-ink/gu)?.length ?? 0).toBe(1)
  })

  test('offers no lasting answer when a change of permission goes with the call', () => {
    const html = approval({ both: 'Connect and give it to Vie perso', alone: 'Only connect' })
    expect(buttons(html).some((words) => words.startsWith('Always allow'))).toBe(false)
    // One other way is left: a quiet button of its own, not a menu of one row.
    expect(buttons(html)).toContain('Refuse and say why')
    expect(buttons(html)).not.toContain('More')
  })
})

describe('what a program asks for', () => {
  test('never speaks of a Wicamarade, nor shows an owner as code', () => {
    const html = sheet(
      { for: 'secret', fields: [{ name: 'value', label: 'The key' }] },
      'program',
      { name: 'Notion', owner: { kind: 'person', id: 'ada' } },
    )
    expect(html).toContain('never the program')
    expect(html).not.toContain('Wicamarade')
    expect(html).not.toContain('kind')
    expect(html).toContain('Belongs to')
  })
})

test('a question with set answers shows them, none chosen, and cannot be accepted before', () => {
  const html = sheet({
    for: 'proposal',
    says: 'Create the API key “Script”.',
    fields: [
      {
        name: 'unasked',
        label: 'May it send messages without asking?',
        options: [
          { value: 'pending', label: 'Ask me each time' },
          { value: 'allow', label: 'Without asking' },
        ],
      },
    ],
  })
  expect(html).toContain('Ask me each time')
  expect(html).not.toContain('type="password"')
  expect(html).not.toContain('checked=""')
  expect(html).not.toContain('aria-checked="true"')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:<[^>]+>)*Accept/u)
})

test('a sign-in to a model provider names it', () => {
  const html = sheet({
    for: 'model-sign-in',
    provider: 'xai',
    name: 'Grok',
    owner: { kind: 'person', id: '' },
  })
  expect(html).toContain('Grok')
  expect(buttons(html)).toContain('Sign in')
})

test('a secret shown once is the address when there is one, else the key itself', () => {
  expect(secretText({ key: { id: 'k', name: 'My script' }, token: 'wica_abc' })).toBe('wica_abc')
  expect(secretText({ token: 't', url: 'https://wica.test/hooks/t' })).toBe(
    'https://wica.test/hooks/t',
  )
  expect(secretText(undefined)).toBeNull()
})
