// What a rule of the tool approvals can name: the words a person reads lead to the exact name the
// rule holds, and a name that matches nothing is told apart.

import { describe, expect, test } from 'bun:test'
import type { ConnectorView } from '@workers-intelligence-commons/wica-client'
import { knownTools, namesSomething, patternOf } from '../src/settings/known-tools.ts'

const connector = (name: string, labels: readonly string[]) =>
  ({ name, accounts: labels.map((label) => ({ label })) }) as unknown as ConnectorView

const known = knownTools(
  [connector('notion', ['notion', 'work'])],
  ['write_note', 'notion__search'],
)

describe('the tools a rule can name', () => {
  test('cover each account of a service as Wica names its tools', () => {
    const patterns = known.map((tool) => tool.pattern)
    expect(patterns).toContain('notion__*')
    expect(patterns).toContain('notion_work__*')
  })

  test('never read the same for two tools', () => {
    expect(new Set(known.map((tool) => tool.words)).size).toBe(known.length)
  })

  test('are found by the words a request shows, whatever their case', () => {
    expect(patternOf('write Note', known)).toBe('write_note')
    expect(patternOf(' notion* ', known)).toBe('notion*')
  })

  test('tell a pattern that matches a tool from one that matches none', () => {
    expect(namesSomething('notion*', known)).toBe(true)
    expect(namesSomething('notion__create', known)).toBe(true)
    expect(namesSomething('Write notes', known)).toBe(false)
  })
})
