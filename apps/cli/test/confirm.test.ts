// The person at the machine confirms on the terminal the actions their settings name (ADR 0012).

import { expect, test } from 'bun:test'
import { PassThrough } from 'node:stream'
import { type Terminal, terminalConfirm } from '../src/confirm.ts'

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
