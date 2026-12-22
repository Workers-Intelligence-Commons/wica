// The theme (ADR 0056): Wica keeps it, and takes once the one a person chose when only their
// browser kept it. Wica is a variable here, which leaves the server's side to its own tests.

import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { AccountView, WicaClient } from '@workers-intelligence-commons/wica-client'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { keepTheme, readTheme, themeChoice } = await import('../src/shell/theme.ts')

const original = globalThis.localStorage
let browser: Map<string, string>
let kept: AccountView['theme']
const open = (held: Record<string, string>) => {
  browser = new Map(Object.entries(held))
  globalThis.localStorage = {
    getItem: (key: string) => browser.get(key) ?? null,
    setItem: (key: string, value: string) => void browser.set(key, value),
    removeItem: (key: string) => void browser.delete(key),
  } as Storage
}
const client = {
  me: async () => ({ ok: true, value: { theme: kept } }),
  setTheme: async (theme: 'light' | 'dark' | 'system') => {
    kept = theme
    return { ok: true, value: null }
  },
} as unknown as WicaClient

beforeEach(() => {
  kept = null
})
afterEach(() => {
  globalThis.localStorage = original
})

test('the theme chosen when only the browser kept it goes to Wica once', async () => {
  open({ 'wica:theme': 'dark' })
  await readTheme(client)
  expect([kept, themeChoice()]).toEqual(['dark', 'dark'])
  // Someone who never chose, on the same browser, then follows their system.
  kept = null
  await readTheme(client)
  expect([kept, themeChoice()]).toEqual([null, 'system'])
})

test("Wica's choice wins over a browser's older one, its system's theme included", async () => {
  for (const chosen of ['light', 'system'] as const) {
    open({ 'wica:theme': 'dark' })
    kept = chosen
    await readTheme(client)
    expect([kept, themeChoice()]).toEqual([chosen, chosen])
  }
})

test('a theme Wica could not take stays in the browser and is sent again', async () => {
  open({ 'wica:theme': 'dark' })
  const down = { ...client, setTheme: async () => ({ ok: false }) } as unknown as WicaClient
  await readTheme(down)
  expect([kept, themeChoice()]).toEqual([null, 'dark'])
  await readTheme(client)
  expect(kept).toBe('dark')
})

test('a browser that kept nothing says nothing to Wica', async () => {
  open({})
  await readTheme(client)
  expect([kept, themeChoice()]).toEqual([null, 'system'])
  keepTheme('light')
  expect(themeChoice()).toBe('light')
})
