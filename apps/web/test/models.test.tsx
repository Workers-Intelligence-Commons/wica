// The list of providers in Settings, and what the key window says when a key did not connect.

import { describe, expect, test } from 'bun:test'
import type { ProviderAccessView } from '@workers-intelligence-commons/wica-client'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { keyFailure, providerGroups } = await import('../src/settings/Models.tsx')

const provider = (id: string, connection: ProviderAccessView['connection'] = null) =>
  ({
    id,
    name: id === 'test' ? 'Test' : id.toUpperCase(),
    apiKey: { name: 'KEY', settings: [] },
    signIn: null,
    connection,
  }) as unknown as ProviderAccessView

describe('the list of providers', () => {
  const all = [
    provider('minimax-cn'),
    provider('openai'),
    provider('test', { kind: 'always' } as ProviderAccessView['connection']),
    provider('groq', { kind: 'key', since: '2026-12-01' } as ProviderAccessView['connection']),
    provider('anthropic'),
  ]

  test('shows those connected, then the known ones and Test, and folds the others', () => {
    const { first, rest } = providerGroups(all, '')
    expect(first.map((p) => p.id)).toEqual(['groq', 'openai', 'anthropic', 'test'])
    expect(rest.map((p) => p.id)).toEqual(['minimax-cn'])
  })

  test('a search shows every match, folded or not', () => {
    const { first, rest } = providerGroups(all, 'mini')
    expect(first.map((p) => p.id)).toEqual(['minimax-cn'])
    expect(rest).toEqual([])
  })
})

describe('a key that did not connect', () => {
  test('says whether the provider refused it or could not be reached', () => {
    expect(keyFailure('OpenAI', 'KeyRefused')).toBe(
      'OpenAI refused this key. Check that you copied all of it, or create a new one.',
    )
    expect(keyFailure('OpenAI', 'ProviderUnreachable')).toBe(
      'Wica could not reach OpenAI to check this key. Try again in a moment.',
    )
    expect(keyFailure('OpenAI', 'StorageUnavailable')).toBeNull()
  })
})

describe("a Connector's account", () => {
  test('says it is signed in only when it signed in, and nothing for a server never reached', async () => {
    const { accountStatus } = await import('../src/settings/Connectors.tsx')
    expect(accountStatus('ready', true)).toEqual({ word: 'Signed in', ready: true })
    expect(accountStatus('ready', false)).toBeNull()
    expect(accountStatus('sign-in', false)).toEqual({ word: 'Needs sign-in', ready: false })
  })
})
