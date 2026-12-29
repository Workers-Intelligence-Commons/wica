// How Wica looks (ADR 0056): Wica keeps it, and takes once the one a person chose when only their
// browser kept it. Wica is a variable here, which leaves the server's side to its own tests.

import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { AccountView, WicaClient } from '@workers-intelligence-commons/wica-client'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { choiceOf, keep, readDisplay, SIZE, THEME } = await import('../src/shell/display.ts')

const original = globalThis.localStorage
let browser: Map<string, string>
let kept: AccountView['theme']
let size: AccountView['textSize'] = null
const open = (held: Record<string, string>) => {
  browser = new Map(Object.entries(held))
  globalThis.localStorage = {
    getItem: (key: string) => browser.get(key) ?? null,
    setItem: (key: string, value: string) => void browser.set(key, value),
    removeItem: (key: string) => void browser.delete(key),
  } as Storage
}
const client = {
  me: async () => ({ ok: true, value: { theme: kept, textSize: size } }),
  setTheme: async (theme: 'light' | 'dark' | 'system') => {
    kept = theme
    return { ok: true, value: null }
  },
  setLanguage: async () => ({ ok: true, value: null }),
} as unknown as WicaClient

beforeEach(() => {
  kept = null
})
afterEach(() => {
  globalThis.localStorage = original
})

test('the theme chosen when only the browser kept it goes to Wica once', async () => {
  open({ 'wica:theme': 'dark' })
  await readDisplay(client)
  expect([kept, choiceOf(THEME)]).toEqual(['dark', 'dark'])
  // Someone who never chose, on the same browser, then follows their system.
  kept = null
  await readDisplay(client)
  expect([kept, choiceOf(THEME)]).toEqual([null, 'system'])
})

test("Wica's choice wins over a browser's older one, its system's theme included", async () => {
  for (const chosen of ['light', 'system'] as const) {
    open({ 'wica:theme': 'dark' })
    kept = chosen
    await readDisplay(client)
    expect([kept, choiceOf(THEME)]).toEqual([chosen, chosen])
  }
})

test('a theme Wica could not take stays in the browser and is sent again', async () => {
  open({ 'wica:theme': 'dark' })
  const down = { ...client, setTheme: async () => ({ ok: false }) } as unknown as WicaClient
  await readDisplay(down)
  expect([kept, choiceOf(THEME)]).toEqual([null, 'dark'])
  await readDisplay(client)
  expect(kept).toBe('dark')
})

test('a browser that kept nothing says nothing to Wica', async () => {
  open({})
  await readDisplay(client)
  expect([kept, choiceOf(THEME)]).toEqual([null, 'system'])
  keep(THEME, 'light')
  expect(choiceOf(THEME)).toBe('light')
})

test('the size of the text follows Wica on its own', async () => {
  open({ 'wica:theme': 'dark' })
  kept = 'dark'
  size = 'largest'
  await readDisplay(client)
  expect([choiceOf(THEME), choiceOf(SIZE)]).toEqual(['dark', 'largest'])
  size = null
  await readDisplay(client)
  expect([choiceOf(THEME), choiceOf(SIZE)]).toEqual(['dark', 'usual'])
})
