import { expect, test } from 'bun:test'
import {
  createWicaClient,
  type SharedStream,
  type StreamEvent,
} from '@workers-intelligence-commons/wica-client'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import manifest from '../package.json'
import {
  WicaProvider,
  streamStore,
  useAgents,
  useConversation,
  useWicaClient,
  useAccount,
  useApiKeys,
  useConnectorCatalog,
  useConnectors,
  useConsentAnswers,
  useContributions,
  useModelAccess,
  useModels,
  useSend,
  useSession,
  useSkills,
} from '../src/index.ts'

test('the package name resolves to its entry', async () => {
  const entry = await import('@workers-intelligence-commons/wica-react')
  expect(entry.packageName).toBe(manifest.name)
})

const ignore = () => {}

/** A stream whose events the test sends by hand. */
function fakeStream() {
  let emit: (event: StreamEvent) => void = ignore
  let status: 'connecting' | 'live' = 'connecting'
  let live = new Map<string, string>()
  let open = 0
  const stream: SharedStream = {
    stream: 'conversation:a1',
    listen(onEvent) {
      open += 1
      emit = onEvent
      return { close: () => void (open -= 1) }
    },
    status: () => status,
    live: () => live,
    entries: () => new Map(),
    retry: () => {},
    wake: () => {},
  }
  return {
    stream,
    open: () => open,
    set(next: { status?: 'live'; live?: Map<string, string> }) {
      if (next.status) status = next.status
      if (next.live) live = next.live
      emit(next.live ? { type: 'live', live } : { type: 'status', status })
    },
  }
}

test('a stream store gives a new snapshot only when the status or the live text changed', () => {
  const fake = fakeStream()
  const store = streamStore(fake.stream)
  const first = store.getSnapshot()
  expect(first).toEqual({ status: 'connecting', live: new Map() })
  let renders = 0
  const unsubscribe = store.subscribe(() => renders++)
  expect(fake.open()).toBe(1)

  fake.set({ status: 'live' })
  expect(store.getSnapshot().status).toBe('live')
  fake.set({ status: 'live' })
  expect(renders).toBe(1)

  fake.set({ live: new Map([['c1', 'Hel']]) })
  fake.set({ live: new Map([['c1', 'Hello']]) })
  expect(store.getSnapshot().live).toEqual(new Map([['c1', 'Hello']]))
  expect(renders).toBe(3)

  unsubscribe()
  expect(fake.open()).toBe(0)
})

test('the hooks render without a DOM, as on React Native, before anything arrived', () => {
  const client = createWicaClient({ url: 'http://127.0.0.1:1' })
  const seen: unknown[] = []
  function Screen() {
    const session = useSession()
    const agents = useAgents()
    const conversation = useConversation('a1')
    const send = useSend('a1')
    const resources = [
      useAccount(),
      useSkills(),
      useApiKeys(),
      useConsentAnswers(),
      useContributions(),
      // Every read of the package loads in the same shape.
      useModels(),
      useModelAccess(),
      useConnectorCatalog(),
      useConnectors().connectors,
    ]
    seen.push({
      resources: resources.map((r) => r.state),
      session: session.state,
      agents: agents.agents.length,
      loading: agents.isLoading,
      items: conversation.items.length,
      status: conversation.status,
      pending: send.pending,
    })
    return null
  }
  renderToString(createElement(WicaProvider, { client }, createElement(Screen)))
  expect(seen).toEqual([
    {
      resources: Array.from({ length: 9 }, () => 'loading'),
      session: 'loading',
      agents: 0,
      loading: true,
      items: 0,
      status: 'connecting',
      pending: 0,
    },
  ])
})

function Orphan() {
  useWicaClient()
  return null
}

test('a hook outside a provider says what is missing', () => {
  expect(() => renderToString(createElement(Orphan))).toThrow('WicaProvider')
})
