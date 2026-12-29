// Setup and the house crab's places (the wica-interface skill, "The house crab"): when setup shows,
// which providers it offers and in what order, its stage, the empty rooms, the errors that block,
// and "what is this?". React Native for Web stands in for React Native, as Expo's web export does.

import { describe, expect, test } from 'bun:test'
import type {
  AccountView,
  ModelView,
  ModelsView,
  ProviderAccessView,
} from '@workers-intelligence-commons/wica-client'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { WicaProvider } from '@workers-intelligence-commons/wica-react'
import { renderToStaticMarkup } from 'react-dom/server'

// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const setup = await import('../src/setup/setup.ts')
const { Setup, ownOnly } = await import('../src/setup/Setup.tsx')
const { Blocking, HouseCrab } = await import('../src/rooms/HouseCrab.tsx')
const { emptyHall } = await import('../src/rooms/Hall.tsx')
const { emptyCard } = await import('../src/conversation/Conversation.tsx')
const { placeBeside } = await import('../src/explain/Explain.tsx')
const { EXPLANATIONS, EXPLANATION_MAX, explanationOf } =
  await import('../src/explain/explanations.ts')

const html = renderToStaticMarkup

const model = (access: ModelView['access'], id = 'p/m'): ModelView => ({
  id,
  name: 'M',
  provider: { id: 'p', name: 'P', logo: null },
  reasoningLevels: [],
  contextSize: 1000,
  access,
})
const models = (...access: ModelView['access'][]): ModelsView => ({
  default: 'test/echo',
  defaultReasoning: null,
  defaultLevel: 'test',
  models: access.map((a) => model(a)),
})

describe('when setup shows', () => {
  const fresh = { setupEndedAt: null, started: false, wicamarades: 0, models: models(null) }

  test('to a person with no model of their own and no Wicamarade', () => {
    expect(setup.setupDue(fresh)).toBe(true)
  })

  test('never once it ended, finished or skipped', () => {
    const ended = { ...fresh, setupEndedAt: '2026-12-09T10:00:00.000Z' }
    expect(setup.setupDue(ended)).toBe(false)
    expect(setup.setupDue({ ...ended, started: true })).toBe(false)
  })

  test('not to a person with a model of their own, or with a Wicamarade', () => {
    expect(setup.setupDue({ ...fresh, models: models(null, 'person') })).toBe(false)
    expect(setup.setupDue({ ...fresh, wicamarades: 1 })).toBe(false)
  })

  test('not to a person a bank pays for', () => {
    const bank = { id: 'b', name: 'Shared credit', left: 1 }
    expect(setup.setupDue({ ...fresh, models: { ...models(), bank } })).toBe(false)
  })

  test("still to a person reached only by an organization's or this Wica's models, which setup does not use", () => {
    for (const access of ['organization', 'instance'] as const)
      expect(setup.setupDue({ ...fresh, models: models(null, access) })).toBe(true)
  })

  test('again where it was once the conversation with the house crab began, even with a model and a Wicamarade', () => {
    expect(
      setup.setupDue({ ...fresh, started: true, models: models('person'), wicamarades: 1 }),
    ).toBe(true)
  })
})

const provider = (
  id: string,
  given: Partial<Pick<ProviderAccessView, 'apiKey' | 'signIn' | 'connection'>>,
): ProviderAccessView => ({
  id,
  name: id,
  logo: null,
  apiKey: { name: 'KEY', settings: [] },
  signIn: null,
  connection: null,
  ...given,
})

const ids = (list: readonly ProviderAccessView[]) => list.map((p) => p.id)

describe('the providers setup offers', () => {
  // In the order Wica lists them (ADR 0050), as a Wica that offers every sign-in gives them.
  const every = [
    provider('openai', { signIn: { name: 'Sign in with ChatGPT', subscription: true } }),
    provider('anthropic', {
      signIn: { name: 'Link your Claude organization', subscription: false },
    }),
    provider('google', {}),
    provider('xai', {}),
    provider('mistral', {}),
    provider('opencode-go', {}),
    provider('openrouter', { signIn: { name: 'Sign in with OpenRouter', subscription: false } }),
    provider('test', { apiKey: null, connection: { kind: 'always' } }),
    provider('wica', { apiKey: null, connection: { kind: 'always' } }),
  ]

  test('are ChatGPT, OpenRouter and Anthropic first, then those with a key, and OpenCode Go apart', () => {
    const { first, keys, apart } = setup.setupProviders(every)
    expect(ids(first)).toEqual(['openai', 'openrouter', 'anthropic'])
    expect(ids(keys)).toEqual(['google', 'xai', 'mistral'])
    expect(ids(apart)).toEqual(['opencode-go'])
    expect(setup.setupName(first[0]!)).toBe('ChatGPT')
  })

  test('put a provider whose sign-in this Wica does not offer among those with a key', () => {
    const plain = every.map((p) =>
      p.id === 'openai' || p.id === 'anthropic' ? { ...p, signIn: null } : p,
    )
    const { first, keys } = setup.setupProviders(plain)
    expect(ids(first)).toEqual(['openrouter'])
    expect(ids(keys)).toEqual(['openai', 'anthropic', 'google', 'xai', 'mistral'])
    expect(setup.setupName(keys[0]!)).toBe('openai')
  })

  test("never offer Test or this Wica's own models, which do not set things up", () => {
    const { first, keys, apart } = setup.setupProviders(every)
    expect([...first, ...keys, ...apart].some((p) => p.connection?.kind === 'always')).toBe(false)
  })

  test('say what each one is in daily words', () => {
    for (const p of every) expect(setup.providerWords(p)).toMatch(/^[A-Z].*\.$/u)
    expect(setup.providerWords(every[0]!)).toContain('ChatGPT subscription')
  })
})

describe("the models of the person's setup", () => {
  test('are only their own, the first one chosen when the default is not theirs', () => {
    const given = {
      state: 'ready' as const,
      reload: async () => {},
      value: {
        ...models(),
        default: 'wica/lent',
        models: [
          model('instance', 'wica/lent'),
          model('person', 'own/a'),
          model('person', 'own/b'),
        ],
      },
    }
    const own = ownOnly(given)
    expect(own.state === 'ready' && own.value.models.map((m) => m.id)).toEqual(['own/a', 'own/b'])
    expect(own.state === 'ready' && own.value.default).toBe('own/a')
  })
})

const account: AccountView = {
  id: 'ada',
  name: 'Ada',
  username: 'ada',
  administrator: false,
  awaitsAdministrator: false,
  move: null,
  turnedAwaySince: null,
  email: null,
  signedInAt: null,
  setupEndedAt: null,
  theme: null,
  language: 'system',
  systemLanguage: null,
  textSize: null,
  organizations: [],
}
/** A client whose requests never answer: the stage draws while its conversation opens. */
const waiting = createWicaClient({ url: 'http://wica.test', fetch: () => new Promise(() => {}) })

describe('the stage of setup', () => {
  const out = html(
    <WicaProvider client={waiting}>
      <Setup account={account} onEnd={() => {}} />
    </WicaProvider>,
  )

  test('is full screen: no rail, no sidebar, no toast slot', () => {
    expect(out).toContain('wica-setup')
    expect(out).not.toContain('wica-rail')
    expect(out).not.toContain('wica-side')
    expect(out).not.toContain('wica-toast')
  })

  test('can be skipped at once, quietly, with no red button of its own', () => {
    expect(out).toMatch(/wic-btn-quiet[^>]*>Skip setup</u)
    expect(out).not.toContain('wic-btn-primary')
  })
})

describe("the house crab's other places", () => {
  test('an empty hall and an empty conversation give it a card, never a bubble', () => {
    expect(emptyHall()).toBe('No Wicamarade here yet.')
    expect(emptyCard('Rex')).toBe('Say hello below, and ask Rex what it can do.')
    expect(emptyCard(null)).toBe('Nothing yet. Write the first message below.')
    const out = html(<HouseCrab>{emptyHall()}</HouseCrab>)
    expect(out).toMatch(/wica-house-card[^>]*>[\s\S]*No Wicamarade here yet\./u)
  })

  test('an error that blocks holds what broke on its card, then the way on', () => {
    const out = html(
      <Blocking title="No such page" action={<span>Back</span>}>
        It may have changed.
      </Blocking>,
    )
    expect(out).toContain('role="alert"')
    expect(out).toMatch(/wica-house-card[^>]*>[\s\S]*role="heading"[^>]*>No such page</u)
    expect(out.indexOf('It may have changed.')).toBeGreaterThan(out.indexOf('No such page'))
    expect(out).toContain('<span>Back</span>')
  })
})

describe('what is this?', () => {
  test('every explanation fits on the card, and only known parts are explained', () => {
    for (const text of Object.values(EXPLANATIONS)) {
      expect(text.length).toBeLessThanOrEqual(EXPLANATION_MAX)
      expect(text).not.toMatch(/[“”"«»]|\bI\b/u)
    }
    expect(explanationOf('rail')).toBe(EXPLANATIONS.rail)
    expect(explanationOf('toString')).toBeNull()
    expect(explanationOf(undefined)).toBeNull()
  })

  const view = { width: 1440, height: 900 }
  const size = { width: 208, height: 396 }

  test('stands beside the part, to its right when it fits, else to its left', () => {
    const rail = { left: 12, top: 600, width: 48, height: 48 }
    expect(placeBeside(rail, size, view)).toEqual({ left: 72, top: 426 })
    const edge = { left: 1380, top: 100, width: 48, height: 48 }
    expect(placeBeside(edge, size, view)).toEqual({ left: 1160, top: 12 })
  })

  test('stays inside the window', () => {
    const wide = { left: 0, top: 850, width: 1440, height: 40 }
    const place = placeBeside(wide, size, view)
    expect(place.left).toBeGreaterThanOrEqual(12)
    expect(place.top).toBeGreaterThanOrEqual(12)
    expect(place.top + size.height).toBeLessThanOrEqual(view.height - 12)
  })

  test('on a phone, stands right under the part, or right over a part low on the screen', () => {
    const phone = { width: 390, height: 844 }
    const small = { width: 264, height: 240 }
    const high = { left: 200, top: 4, width: 44, height: 44 }
    expect(placeBeside(high, small, phone).top).toBe(60)
    const low = { left: 200, top: 700, width: 44, height: 44 }
    expect(placeBeside(low, small, phone).top + small.height).toBe(688)
  })

  test('stands at the bottom of a part that leaves no room around it, such as a whole page', () => {
    const phone = { width: 390, height: 844 }
    const page = { left: 0, top: 60, width: 390, height: 784 }
    expect(placeBeside(page, { width: 264, height: 240 }, phone).top).toBe(592)
  })

  test('leaves a part in sight that has too little room over and under it', () => {
    const phone = { width: 390, height: 640 }
    const low = { left: 0, top: 300, width: 390, height: 250 }
    const card = { width: 264, height: 300 }
    const { top } = placeBeside(low, card, phone)
    const hidden = Math.max(0, Math.min(top + card.height, 550) - Math.max(top, 300))
    expect(hidden).toBeLessThan(low.height / 2)
  })
})

describe('setup under reduced motion', () => {
  test('stops the papers moving and hides none of them', async () => {
    const css = await Bun.file(new URL('../src/house.css', import.meta.url)).text()
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    const block = reduced.slice(0, reduced.indexOf('\n}\n'))
    expect(block).toContain('#root .wica-paper')
    expect(block).toContain('animation: none')
    expect(block).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:\s*0/u)
  })
})
