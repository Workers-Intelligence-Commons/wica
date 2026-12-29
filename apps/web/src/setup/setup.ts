// When setup shows, and which providers it offers first. Setup is one conversation with the house
// crab: it shows to a person who has no model of their own and no Wicamarade yet, and again to a
// person who began it, until they finish or skip it, which Wica keeps on the server for every
// device. Wica lends no model to set things up: the person's own access pays, else that of an
// organization of theirs.

import type { ModelsView, ProviderAccessView } from '@workers-intelligence-commons/wica-client'

/** Whether a model reaches the person through access of their own, which they pay for. */
export const ownModels = (models: ModelsView): boolean =>
  models.models.some((model) => model.access === 'person')

/**
 * Whether setup shows: never once it ended; always once the conversation with the house crab
 * began, so that it goes on where it was; otherwise only to a person with no model of their own
 * and no Wicamarade, whom no bank pays for either (ADR 0089).
 */
export function setupDue(given: {
  readonly setupEndedAt: string | null
  /** Whether the conversation with the house crab began. */
  readonly started: boolean
  readonly wicamarades: number
  readonly models: ModelsView
}): boolean {
  if (given.setupEndedAt !== null) return false
  if (given.started) return true
  return given.wicamarades === 0 && !ownModels(given.models) && given.models.bank === undefined
}

/** The providers setup offers first, in this order, each when this Wica offers its sign-in. */
const FIRST = ['openai', 'openrouter', 'anthropic'] as const

/** A provider whose terms open it only to a person's own use, which setup sets apart. */
const APART = 'opencode-go'

/**
 * The providers setup offers, in three groups: first those a person joins by signing in, ChatGPT
 * with its subscription, OpenRouter and Anthropic, each when this Wica offers its sign-in; then
 * those that need a key, in the order Wica gives; and apart, OpenCode Go. A provider that is
 * always there, such as Test or this Wica's own models, is not among them: setup runs only on
 * the person's own access.
 */
export function setupProviders(providers: readonly ProviderAccessView[]): {
  readonly first: readonly ProviderAccessView[]
  readonly keys: readonly ProviderAccessView[]
  readonly apart: readonly ProviderAccessView[]
} {
  const offered = providers.filter((p) => p.connection?.kind !== 'always')
  const first = FIRST.flatMap((id) =>
    offered.filter(
      (p) => p.id === id && p.signIn !== null && (id !== 'openai' || p.signIn.subscription),
    ),
  )
  const rest = offered.filter((p) => !first.includes(p))
  return {
    first,
    keys: rest.filter((p) => p.id !== APART && p.apiKey !== null),
    apart: rest.filter((p) => p.id === APART),
  }
}

/** The name a person knows a provider of the first group by: ChatGPT for OpenAI's plan. */
export const setupName = (provider: Pick<ProviderAccessView, 'id' | 'name' | 'signIn'>) =>
  provider.id === 'openai' && provider.signIn?.subscription ? 'ChatGPT' : provider.name

/** What each provider is, in daily words, on its paper. */
export function providerWords(provider: Pick<ProviderAccessView, 'id' | 'signIn'>): string {
  switch (provider.id) {
    case 'openai':
      return provider.signIn?.subscription
        ? 'Use the ChatGPT subscription you already pay for.'
        : "OpenAI's models, with a key from your OpenAI account."
    case 'openrouter':
      return 'Many models in one account, which you top up as you go.'
    case 'anthropic':
      return provider.signIn
        ? 'Claude, billed to your Claude organization.'
        : 'Claude, with a key from your Anthropic account.'
    case APART:
      return 'For coding, on a Wica that runs for you alone, as its terms ask.'
    default:
      return 'With a key, which you copy from your account there.'
  }
}
