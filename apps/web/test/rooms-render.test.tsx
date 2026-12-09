// The pieces of the rooms as the web build draws them: React Native for Web stands in for React
// Native, as Expo's web export does.

import { plugin } from 'bun'
import { describe, expect, test } from 'bun:test'
import type { AgentRow, ModelsView } from '@workers-intelligence-commons/wica-client'
import { ICONS } from '@workers-intelligence-commons/icons'
import { renderToStaticMarkup } from 'react-dom/server'

plugin({
  name: 'react-native for the web',
  setup(build) {
    const web = Bun.resolveSync('react-native-web', import.meta.dir)
    build.onLoad({ filter: /\/node_modules\/react-native\/index\.js$/u }, () => ({
      contents: `export * from ${JSON.stringify(web)}`,
      loader: 'js',
    }))
  },
})

const { IconButton, IconLink } = await import('../src/ui/IconButton.tsx')
const { PresenceDot } = await import('../src/rooms/Avatar.tsx')
const { Room, openingView } = await import('../src/rooms/Room.tsx')
const { Toast } = await import('../src/notices.tsx')
const { choiceWords } = await import('../src/composer/MessageComposer.tsx')
const { waitingOf } = await import('../src/rooms/Hall.tsx')

const html = renderToStaticMarkup

describe('an icon alone', () => {
  test('says its words to screen readers and in a tooltip, and draws an icon of wic-icons', () => {
    const out = html(
      <IconButton icon="brain" label="Show the reasoning" count={3} onPress={() => {}} />,
    )
    expect(out).toContain('aria-label="Show the reasoning"')
    expect(out).toMatch(/class="[^"]*wica-tip[^"]*"[^>]*>Show the reasoning</u)
    expect(out).toContain(`<path d="${ICONS.brain}">`)
    expect(out).toContain('>3<')
  })

  test('says whether what it opens is open, and leads to its page as a link', () => {
    expect(html(<IconButton icon="info" label="Details" expanded onPress={() => {}} />)).toContain(
      'aria-expanded="true"',
    )
    const link = html(<IconLink icon="house" label="Home" to={{ page: 'home' }} current />)
    expect(link).toContain('href="/"')
    expect(link).toContain('aria-current="page"')
  })
})

describe('the presence dot', () => {
  test('shows nothing for an idle Wicamarade, and a named shape for each other state', () => {
    expect(html(<PresenceDot presence="idle" />)).toBe('')
    for (const [presence, word] of [
      ['working', 'Working'],
      ['waiting', 'Waits for you'],
      ['stopped', 'Stopped'],
    ] as const) {
      const out = html(<PresenceDot presence={presence} />)
      expect(out).toContain(`aria-label="${word}"`)
      expect(out).toContain(`wica-dot-${presence}`)
    }
  })
})

describe('a room', () => {
  const views = [
    { id: 'did', icon: 'list-checks', label: 'What Papers did', render: () => 'steps' },
    { id: 'markdown', icon: 'markdown-logo', label: 'As Markdown', render: () => 'text' },
  ] as const

  test('opens with its dock closed, its tabs on the edge, and its name on the wall', () => {
    const out = html(
      <Room title="Papers" crab="agt_3c6ef362" views={views}>
        conversation
      </Room>,
    )
    expect(out).toMatch(/<h1[^>]*role="heading"/u)
    expect(out).toContain('>Papers<')
    expect(out).toContain('href="/"')
    expect(out).toContain('role="tablist"')
    expect(out.match(/role="tab"/gu)).toHaveLength(2)
    expect(out).not.toContain('aria-selected="true"')
    expect(out).not.toContain('role="tabpanel"')
    expect(out).not.toContain('steps')
  })

  test('opens its dock on the view used last, or on the first one', () => {
    expect(openingView(views, 'markdown')).toBe('markdown')
    expect(openingView(views, 'machines')).toBe('did')
    expect(openingView(views, null)).toBe('did')
    expect(openingView([], null)).toBeNull()
  })
})

describe('a toast', () => {
  test('is one sentence, an icon, the count of the others, its action and a close button', () => {
    const out = html(
      <Toast
        notice={{
          id: 1,
          place: '/',
          at: '2026-12-09T10:00:00.000Z',
          text: '“Papers” is in the trash.',
          warn: true,
          action: { label: 'Undo', run: () => {} },
        }}
        more={2}
        onClose={() => {}}
      />,
    )
    expect(out).toContain('role="status"')
    expect(out).toContain('wica-toast-warn')
    expect(out).toContain('“Papers” is in the trash.')
    expect(out).toContain('aria-label="2 more"')
    expect(out).toContain('>Undo<')
    expect(out).toContain('aria-label="Close"')
    expect(out).toContain(`<path d="${ICONS.warning}">`)
  })
})

describe('the model icon of the composer', () => {
  const models: ModelsView = {
    default: 'test/replies',
    models: [
      {
        id: 'test/replies',
        name: 'Replies',
        provider: { id: 'test', name: 'Test', logo: null },
        reasoningLevels: ['low', 'high'],
        contextSize: 1000,
        access: null,
      },
      {
        id: 'test/plain',
        name: 'Plain',
        provider: { id: 'test', name: 'Test', logo: null },
        reasoningLevels: [],
        contextSize: 1000,
        access: null,
      },
    ],
  }

  test('names the model and the reasoning level the next message goes with', () => {
    expect(choiceWords(null, { model: null, reasoning: null })).toBe('Loading the models')
    expect(choiceWords(models, { model: null, reasoning: null })).toBe(
      'Model: Replies, default reasoning',
    )
    expect(choiceWords(models, { model: 'test/replies', reasoning: 'high' })).toBe(
      'Model: Replies, high reasoning',
    )
    expect(choiceWords(models, { model: 'test/plain', reasoning: null })).toBe('Model: Plain')
  })
})

const agent = (id: string): AgentRow => ({
  id,
  kind: 'agent',
  parentId: null,
  name: id,
  model: null,
  organizationId: null,
  stopped: false,
  hasWebhook: false,
  createdAt: '2026-12-01T00:00:00.000Z',
})

const state = (requests: number, unread: number) => ({
  presence: 'idle' as const,
  doing: null,
  unread,
  requests: Array.from({ length: requests }, (_, i) => ({
    type: 'question' as const,
    key: `q${i}`,
    callId: `c${i}`,
    input: { kind: 'confirm' as const, question: 'Now?' },
  })),
  lastReply: { key: 'r', text: 'Done.' },
})

describe('the hall', () => {
  test('shows every request first, then the rooms with replies unread', () => {
    const waiting = waitingOf(
      [agent('garden'), agent('papers'), agent('letters')],
      new Map([
        ['garden', state(0, 2)],
        ['papers', state(1, 0)],
        ['letters', state(0, 0)],
      ]),
    )
    expect(waiting.map((w) => [w.kind, w.agent.id])).toEqual([
      ['request', 'papers'],
      ['result', 'garden'],
    ])
  })
})
