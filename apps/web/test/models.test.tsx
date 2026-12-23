// The model servers in Settings, and what the key window says when a key did not connect.

import { describe, expect, test } from 'bun:test'
import type { MachineView } from '@workers-intelligence-commons/wica-client'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { renderToStaticMarkup } = await import('react-dom/server')
const { ICONS } = await import('@workers-intelligence-commons/icons')
const { ProviderLogo } = await import('../src/composer/ProviderLogo.tsx')
const { keyFailure, serverFailure, serverLine } = await import('../src/settings/Models.tsx')

test('a model server shows as a computer, a company by its logo, and any other by its initial', () => {
  const mark = (id: string, logo: string | null = null) =>
    renderToStaticMarkup(<ProviderLogo provider={{ id, name: 'My provider', logo }} />)
  expect(mark('server-1a2b3c')).toContain(ICONS['desktop-tower'])
  expect(mark('anthropic', 'anthropic')).toContain('/logos/anthropic.svg')
  expect(mark('gone')).toContain('>M<')
})

describe('a model server', () => {
  const server = {
    id: 'server-1',
    name: 'Llama',
    baseUrl: 'http://100.80.210.91:8080/v1',
    api: 'chat-completions',
    machine: 'm1',
    key: true,
    since: '2026-12-16T00:00:00Z',
  } as const
  const laptop = { id: 'm1', name: 'laptop' } as unknown as MachineView

  test('says where it is and the path Wica takes to it', () => {
    expect(serverLine(server, [laptop])).toBe(
      'http://100.80.210.91:8080/v1, reached through laptop, with a key.',
    )
    expect(serverLine({ ...server, machine: null, key: false }, [])).toBe(
      'http://100.80.210.91:8080/v1, reached directly.',
    )
  })

  test('says why it was not added, naming the machine that could not reach it', () => {
    expect(serverFailure('ProviderUnreachable', 'laptop')).toContain('laptop could not reach')
    expect(serverFailure('ProviderUnreachable')).toContain('Wica could not reach')
    expect(serverFailure('KeyRefused')).toBe('The server refused this key.')
    expect(serverFailure('StorageUnavailable')).toBeNull()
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
