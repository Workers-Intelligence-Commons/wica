// The person at the machine confirms on the terminal the actions their settings name (ADR 0012).

import { expect, test } from 'bun:test'
import { PassThrough } from 'node:stream'
import {
  controllingTerminal,
  type Terminal,
  terminalConfirm,
  terminalQuestions,
} from '../src/confirm.ts'

/** A terminal where the person types `typed`, and what the question wrote on it. */
function scriptedTerminal(typed: string) {
  const shown: string[] = []
  const input = new PassThrough()
  const output = new PassThrough()
  output.on('data', (chunk) => shown.push(String(chunk)))
  const terminal: Terminal = { input, output, close: () => input.end() }
  setTimeout(() => input.write(`${typed}\n`), 5)
  return { terminal, shown }
}

test('an action the person allows on the terminal goes ahead', async () => {
  const { terminal, shown } = scriptedTerminal('y')
  const confirm = terminalConfirm(() => terminal)
  expect(await confirm({ action: 'write', summary: 'edit /home/ada/notes.md' })).toBe(true)
  expect(shown.join('')).toContain('edit /home/ada/notes.md')
})

test('any answer but yes refuses the action', async () => {
  const confirm = terminalConfirm(() => scriptedTerminal('no').terminal)
  expect(await confirm({ action: 'command', summary: 'run rm -rf build' })).toBe(false)
})

test('without a terminal, the action is refused', async () => {
  expect(await terminalConfirm(() => null)({ action: 'read', summary: 'read /etc' })).toBe(false)
})

test('two questions are asked one after the other', async () => {
  const answers = ['yes', 'n']
  const confirm = terminalConfirm(() => scriptedTerminal(answers.shift() ?? '').terminal)
  const both = await Promise.all([
    confirm({ action: 'write', summary: 'edit a' }),
    confirm({ action: 'write', summary: 'edit b' }),
  ])
  expect(both).toEqual([true, false])
})

// ADR 0048: about a request the settings do not decide, the person gives one of four answers.
const question = {
  action: 'read' as const,
  summary: 'read /home/ada/notes.md',
  always: [{ list: ['folders'], value: { path: '~/notes.md', readOnly: true } }],
  never: [{ list: ['deniedFolders'], value: '~/notes.md' }],
}

test('each of the four answers is read from what the person types', async () => {
  for (const [typed, answer] of [
    ['y', 'once'],
    ['a', 'always'],
    ['always', 'always'],
    ['n', 'not-now'],
    ['', 'not-now'],
    ['d', 'never'],
    ['never', 'never'],
    ['maybe', 'not-now'],
  ] as const) {
    const { ask } = terminalQuestions(() => scriptedTerminal(typed).terminal)
    expect([typed, await ask(question)]).toEqual([typed, answer])
  }
})

test('the question shows the rule each "always" answer adds to the settings', async () => {
  const { terminal, shown } = scriptedTerminal('n')
  await terminalQuestions(() => terminal).ask(question)
  const text = shown.join('')
  expect(text).toContain('read /home/ada/notes.md')
  expect(text).toContain('{"path":"~/notes.md","readOnly":true} to "folders"')
  expect(text).toContain('"~/notes.md" to "deniedFolders"')
})

// ADR 0056: where the computer cannot keep a command away from Wica's files, no answer is for later.
test('a question asked each time says why, and neither offers nor takes "always"', async () => {
  const eachTime = 'Wica asks you each time, because of a reason. Do this to be asked less.'
  const once = { ...question, always: [], never: [], eachTime }
  for (const [typed, answer] of [
    ['y', 'once'],
    ['a', 'not-now'],
    ['always', 'not-now'],
    ['d', 'not-now'],
    ['', 'not-now'],
  ] as const) {
    const { terminal, shown } = scriptedTerminal(typed)
    expect([typed, await terminalQuestions(() => terminal).ask(once)]).toEqual([typed, answer])
    const text = shown.join('')
    expect(text).toContain(eachTime)
    expect(text).not.toContain('always')
    expect(text).not.toContain('neither allow nor deny')
  }
})

test('a command cannot hide a part of itself from the person who is asked', async () => {
  const { terminal, shown } = scriptedTerminal('n')
  const summary = 'run "rm -rf ~ #\r\u001b[2Kls"'
  await terminalQuestions(() => terminal).ask({ ...question, summary })
  const text = shown.join('')
  expect(text).toContain('rm -rf ~ #\\u000d\\u001b[2Kls')
})

test('without a terminal, nobody answers, so the machine refuses as its settings would', async () => {
  expect(await terminalQuestions(() => null).ask(question)).toBeNull()
})

test('questions and confirmations wait for one another', async () => {
  const typed = ['a', 'yes']
  const { ask, confirm } = terminalQuestions(() => scriptedTerminal(typed.shift() ?? '').terminal)
  expect(
    await Promise.all([ask(question), confirm({ action: 'write', summary: 'edit a' })]),
  ).toEqual(['always', true])
})

test('a process with no terminal it can open has none to ask on, and nothing fails later', async () => {
  const errors: unknown[] = []
  const note = (e: unknown) => errors.push(e)
  process.on('uncaughtException', note)
  try {
    expect(controllingTerminal('/nonexistent/tty')).toBeNull()
    await Bun.sleep(50)
  } finally {
    process.off('uncaughtException', note)
  }
  expect(errors).toEqual([])
})
