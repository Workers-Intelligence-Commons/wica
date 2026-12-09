// The title of the browser's tab for each page (ADR 0041); the browser tests check that it follows
// the page and the rooms as they change.

import { expect, test } from 'bun:test'
import { pageName, tabTitle } from '../src/shell/title.tsx'

const names = (id: string) => ({ papers: 'Papers', seeds: 'Seeds' })[id]

test('the tab names the page, then Wica, and counts what waits in front', () => {
  expect(tabTitle(pageName({ page: 'home' }))).toBe('Hall · Wica')
  expect(tabTitle(pageName({ page: 'home' }), 2)).toBe('(2) Hall · Wica')
  expect(tabTitle(pageName({ page: 'agent', agentId: 'papers' }, names))).toBe('Papers · Wica')
  expect(tabTitle(pageName({ page: 'conversation', conversationId: 'seeds' }, names))).toBe(
    'Seeds · Wica',
  )
  expect(tabTitle(pageName({ page: 'conversation', conversationId: 'untitled' }, names))).toBe(
    'Quick question · Wica',
  )
  expect(tabTitle(pageName({ page: 'settings', place: { group: 'you', section: 'models' } }))).toBe(
    'Settings · Wica',
  )
  expect(tabTitle(pageName({ page: 'trash' }))).toBe('Trash · Wica')
  // A room whose name is not known yet names Wica alone, rather than a wrong name.
  expect(tabTitle(pageName({ page: 'agent', agentId: 'unknown' }, names))).toBe('Wica')
  expect(tabTitle(null, 1)).toBe('(1) Wica')
})
