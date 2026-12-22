// Setup and the house crab's places (the wica-interface skill, "The house crab"): when setup shows,
// what its stage holds, the empty rooms, the errors that block, and "what is this?". React Native
// for Web stands in for React Native, as Expo's web export does.

import { afterEach, describe, expect, test } from 'bun:test'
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
const {
  Setup,
  CARDS,
  bornCard,
  shownProviders,
  readyText,
  providerLine,
  subscriptionOf,
  soonText,
} = await import('../src/setup/Setup.tsx')
const { Blocking, HouseCrab } = await import('../src/rooms/HouseCrab.tsx')
const { EMPTY_HALL } = await import('../src/rooms/Hall.tsx')
const { emptyCard } = await import('../src/conversation/Conversation.tsx')
const { placeBeside } = await import('../src/explain/Explain.tsx')
const { EXPLANATIONS, EXPLANATION_MAX, explanationOf } =
  await import('../src/explain/explanations.ts')

const html = renderToStaticMarkup

const model = (access: ModelView['access']): ModelView => ({
  id: 'p/m',
  name: 'M',
  provider: { id: 'p', name: 'P', logo: null },
  reasoningLevels: [],
  contextSize: 1000,
  access,
})
const models = (...access: ModelView['access'][]): ModelsView => ({
  default: 'test/echo',
  models: access.map(model),
})

describe('when setup shows', () => {
  const fresh = { setupEndedAt: null, kept: null, wicamarades: 0, models: models(null) }

  test('to a person with no model of their own and no Wicamarade', () => {
    expect(setup.setupDue(fresh)).toBe(true)
  })

  test('never once it ended, finished or skipped', () => {
    expect(setup.setupDue({ ...fresh, setupEndedAt: '2026-12-09T10:00:00.000Z' })).toBe(false)
    expect(
      setup.setupDue({
        ...fresh,
        setupEndedAt: '2026-12-09T10:00:00.000Z',
        kept: { step: 'tools', born: null },
      }),
    ).toBe(false)
  })

  test('not to a person who reaches a model, or who has a Wicamarade', () => {
    for (const access of ['person', 'organization', 'instance'] as const)
      expect(setup.setupDue({ ...fresh, models: models(null, access) })).toBe(false)
    expect(setup.setupDue({ ...fresh, wicamarades: 1 })).toBe(false)
  })

  test('again where it was, once started, even after a model was connected', () => {
    expect(
      setup.setupDue({
        ...fresh,
        kept: { step: 'tools', born: null },
        models: models('person'),
        wicamarades: 1,
      }),
    ).toBe(true)
  })

  test('goes through its three steps in order, as the wica-interface skill asks', () => {
    expect(setup.STEPS).toEqual(['model', 'tools', 'wicamarade'])
    expect(setup.FIRST_PLACE.step).toBe('model')
    expect(setup.stepAfter('model')).toBe('tools')
    expect(setup.stepAfter('tools')).toBe('wicamarade')
    expect(setup.stepAfter('wicamarade')).toBeNull()
  })
})

describe('the place kept in this browser', () => {
  const store = new Map<string, string>()
  const original = globalThis.localStorage
  afterEach(() => {
    store.clear()
    globalThis.localStorage = original
  })
  const useStore = () => {
    globalThis.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    } as Storage
  }

  test('is kept for each person, and forgotten when setup ends', () => {
    useStore()
    expect(setup.keptPlace('ada')).toBeNull()
    setup.keepPlace('ada', { step: 'wicamarade', born: 'agt_1' })
    expect(setup.keptPlace('ada')).toEqual({ step: 'wicamarade', born: 'agt_1' })
    expect(setup.keptPlace('bob')).toBeNull()
    setup.forgetPlace('ada')
    expect(setup.keptPlace('ada')).toBeNull()
  })

  test('is ignored when it is not a step', () => {
    useStore()
    store.set('wica:setup:ada', '{"step":"elsewhere"}')
    expect(setup.keptPlace('ada')).toBeNull()
    store.set('wica:setup:ada', 'not json')
    expect(setup.keptPlace('ada')).toBeNull()
  })
})

const account: AccountView = {
  id: 'ada',
  name: 'Ada',
  administrator: false,
  signedInAt: null,
  setupEndedAt: null,
  theme: null,
  organizations: [],
}
/** A client whose requests never answer: the stage draws while its choices load. */
const waiting = createWicaClient({ url: 'http://wica.test', fetch: () => new Promise(() => {}) })
const stage = (place: Parameters<typeof Setup>[0]['place']) =>
  html(
    <WicaProvider client={waiting}>
      <Setup personId="ada" account={account} place={place} onEnd={() => {}} />
    </WicaProvider>,
  )

describe('the stage of setup', () => {
  test('is full screen: no rail, no sidebar, no toast slot', () => {
    const out = stage({ step: 'model', born: null })
    expect(out).toContain('wica-setup')
    expect(out).not.toContain('wica-rail')
    expect(out).not.toContain('wica-side')
    expect(out).not.toContain('wica-toast')
  })

  test("holds the step's text on the house crab's card, with the step's tape", () => {
    const out = stage({ step: 'tools', born: null })
    expect(out).toContain('class="wica-crab"')
    expect(out).toMatch(/wica-house-card[^>]*>[\s\S]*Step 2 of 3[\s\S]*Your tools/u)
    expect(out).toContain(CARDS.tools.text)
    expect(out.match(/wica-tape/gu)).toHaveLength(1)
  })

  test('has "Next" as its only red button, beside Back, and no Skip that would do the same', () => {
    // The first step has nothing to go back to, so the second one holds Back.
    expect(stage({ step: 'model', born: null })).not.toMatch(/>Back</u)
    const out = stage({ step: 'tools', born: null })
    expect(out.match(/wic-btn-primary/gu)).toHaveLength(1)
    expect(out).toMatch(/wic-btn-primary[^>]*>Next</u)
    expect(out).toMatch(/wic-btn-quiet[^>]*>Back</u)
    expect(out).not.toContain('>Skip<')
  })

  test('shows the progress as three stones, the current one marked', () => {
    const out = stage({ step: 'tools', born: null })
    expect(out.match(/class="[^"]*wica-stone-item/gu)).toHaveLength(3)
    expect(out.match(/wica-stone-done/gu)).toHaveLength(1)
    expect(out).toContain('aria-label="Model, done"')
    expect(out.match(/<[^>]*aria-current="step"[^>]*>/u)?.[0]).toContain('Tools, now')
  })

  test('once the first Wicamarade is born, shows its crab and leads into its room', () => {
    const out = stage({ step: 'wicamarade', born: 'agt_born' })
    expect(out).toContain('aria-label="The crab of Your Wicamarade"')
    expect(out).toMatch(/wic-btn-primary[^>]*>Go in</u)
    expect(out).not.toContain('>Skip<')
  })

  test('gives the house crab no bubble and no quoted sentence', () => {
    // The name's field draws with the design system's React, which this test cannot render.
    for (const place of [
      { step: 'model', born: null },
      { step: 'tools', born: null },
      { step: 'wicamarade', born: 'agt_born' },
    ] as const)
      expect(stage(place)).not.toMatch(/bubble|[“”"]\w[^"”]*[.?!][”"]/u)
    for (const step of setup.STEPS) {
      expect(`${CARDS[step].title} ${CARDS[step].text}`).not.toMatch(/[“”"«»]|\bI\b/u)
    }
    expect(JSON.stringify(bornCard('Rex'))).not.toMatch(/[“”«»]|\bI\b/u)
  })
})

const provider = (
  id: string,
  given: Partial<Pick<ProviderAccessView, 'apiKey' | 'signIn' | 'connection'>>,
): ProviderAccessView => ({
  id,
  name: id,
  logo: null,
  apiKey: null,
  signIn: null,
  connection: null,
  ...given,
})

describe('the choices of setup', () => {
  test('lay out the providers that answer already, Test last of them, then the others in the order Wica gives', () => {
    const shown = shownProviders([
      provider('test', { connection: { kind: 'always' } }),
      provider('key', { apiKey: { name: 'KEY', settings: [] } }),
      provider('sub', { signIn: { name: 'Sub (Pro)', subscription: true } }),
      provider('done', {
        apiKey: { name: 'KEY', settings: [] },
        connection: { kind: 'key', since: '2026-12-01' },
      }),
      provider('k2', { apiKey: { name: 'KEY', settings: [] } }),
      provider('k3', { apiKey: { name: 'KEY', settings: [] } }),
    ])
    // After those ready to use, the order Wica gives, which is the order people prefer (ADR 0050).
    expect(shown.map((p) => p.id)).toEqual(['done', 'test', 'key', 'sub', 'k2', 'k3'])
  })

  test('say first whether the person can go on, and never that written replies are real ones', () => {
    const written = provider('test', { connection: { kind: 'always' } })
    const wica = provider('wica', { connection: { kind: 'always' } })
    const key = provider('key', { apiKey: { name: 'KEY', settings: [] } })
    expect(readyText([key, written, wica])).toStartWith('A model is ready.')
    expect(readyText([key, written])).toContain('written in advance')
    expect(readyText([key])).toStartWith('Connect a model')
  })

  test('goes back a step, and stops before the first one', () => {
    expect(setup.stepBefore('model')).toBeNull()
    expect(setup.stepBefore('tools')).toBe('model')
    expect(setup.stepBefore('wicamarade')).toBe('tools')
  })

  test('say what each provider connects with, in daily words', () => {
    expect(subscriptionOf('Anthropic (Claude Pro/Max)')).toBe('Claude Pro/Max')
    expect(subscriptionOf('Meta (Muse subscription)')).toBe('Muse')
    expect(subscriptionOf('Kimi Code (subscription)')).toBeNull()
    expect(subscriptionOf('GitHub Copilot')).toBe('GitHub Copilot')
    expect(
      providerLine(
        provider('a', {
          signIn: { name: 'Anthropic (Claude Pro/Max)', subscription: true },
          apiKey: { name: 'KEY', settings: [] },
        }),
      ),
    ).toBe('Your Claude Pro/Max subscription, or an API key.')
    expect(
      providerLine(
        provider('k', { signIn: { name: 'Kimi Code (subscription)', subscription: true } }),
      ),
    ).toBe('Your subscription.')
    expect(providerLine(provider('test', { connection: { kind: 'always' } }))).toContain('for free')
    // A model this Wica gives everyone is no Test model, and says so.
    expect(providerLine(provider('wica', { connection: { kind: 'always' } }))).toBe(
      'Ready on this Wica: nothing to connect.',
    )
    expect(providerLine(provider('o', { apiKey: { name: 'KEY', settings: [] } }))).toBe(
      'With an API key, which you copy from your account there.',
    )
  })

  test('put every service that waits for the administrator on one paper', () => {
    expect(soonText([{ name: 'Gmail' }])).toBe(
      'Gmail, once the administrator of this Wica sets it up.',
    )
    expect(
      soonText([{ name: 'Google Drive' }, { name: 'Gmail' }, { name: 'Google Calendar' }]),
    ).toBe(
      'Google Drive, Gmail and Google Calendar, once the administrator of this Wica sets them up.',
    )
    // The administrator is told where to set them up, not to wait for someone else.
    expect(soonText([{ name: 'Gmail' }, { name: 'Google Calendar' }], true)).toBe(
      'Gmail and Google Calendar: you can set them up for everyone later, in Settings.',
    )
  })
})

describe("the house crab's other places", () => {
  test('an empty hall and an empty conversation give it a card, never a bubble', () => {
    expect(EMPTY_HALL).toBe('No Wicamarade here yet.')
    expect(emptyCard('Rex')).toBe('Say hello below, and ask Rex what it can do.')
    expect(emptyCard(null)).toBe('Nothing yet. Write the first message below.')
    const out = html(<HouseCrab>{EMPTY_HALL}</HouseCrab>)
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

  test('lets the stage grow with its papers, so the page scrolls instead of cutting them', async () => {
    const css = await Bun.file(new URL('../src/house.css', import.meta.url)).text()
    expect(css).toMatch(/#root \.wica-setup-floor \{[^}]*min-height: min-content/u)
  })
})
