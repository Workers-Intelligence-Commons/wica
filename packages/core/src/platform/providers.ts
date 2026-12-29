// The providers Wica offers, in the order people prefer them, and each provider's ways in that
// order: a sign-in first where one exists, the API key last (ADR 0050). Their descriptions come
// from the SDK's multi-provider adapter; a way open only to a kind of application is offered only
// where an administrator turned it on, never by changing this code. Anthropic's linked billing is
// the official instance's own agreement, so it lives here and not in the SDK.

import {
  anthropic,
  google,
  mistral,
  openai,
  opencodeGo,
  openrouter,
  xai,
} from '@workers-intelligence-commons/multi-provider'
import { chatgptSignIn } from '../models/adapters/chatgpt/sign-in.ts'
import {
  type LinkedBillingApp,
  linkedBillingSignIn,
} from '../models/adapters/linked-billing/sign-in.ts'
import { openRouterCredit } from '../models/adapters/openrouter/credit.ts'
import { openRouterSignIn } from '../models/adapters/openrouter/sign-in.ts'
import type { OfferedProvider } from '../models/port.ts'
import type { ProvidersSetting, ProviderWay } from '../settings/port.ts'

/**
 * The ways a provider opens only to a kind of application (ADR 0050). Each carries a condition of the
 * provider's terms that an administrator declares this instance meets, in the words they read
 * before they do.
 */
export const WAY_CONDITIONS: Readonly<
  Record<ProviderWay, { readonly name: string; readonly condition: string }>
> = {
  'chatgpt-plan': {
    name: 'ChatGPT subscriptions',
    condition:
      'OpenAI allows it only for open-source applications that run on the computer of the person who uses them. Turn it on only if this Wica runs on your own computer.',
  },
  'opencode-go': {
    name: 'OpenCode Go',
    condition:
      'Its terms allow it only for coding assistants that a person runs for their own use. Turn it on only if this Wica serves nobody but you.',
  },
}

export type OfferedProvidersOptions = {
  /** The providers left out, and the ways turned on. */
  readonly setting: ProvidersSetting
  /** The official instance's OAuth app for Anthropic's linked billing (ADR 0015). */
  readonly linkedBilling?: LinkedBillingApp | null
  /** Reaches the providers' sign-ins. */
  readonly fetch: typeof fetch
  readonly now: () => Date
}

/** The providers this instance offers, the preferred first (ADR 0050). */
export const offeredProviders = (options: OfferedProvidersOptions): OfferedProvider[] =>
  everyProvider(options).filter(({ provider }) => !options.setting.off.includes(provider.id))

/** The providers this instance could offer, those left out included. */
export function everyProvider(options: OfferedProvidersOptions): OfferedProvider[] {
  const { linkedBilling } = options
  const chatgptPlan = options.setting.ways.includes('chatgpt-plan')
  const send = { fetch: options.fetch }
  const offered: OfferedProvider[] = [
    {
      provider: openai,
      logo: 'openai',
      signIn: chatgptPlan ? chatgptSignIn({ ...send, now: options.now }) : null,
      apiKey: true,
      conditionsMet: chatgptPlan ? ['open-source-where-its-user-is'] : [],
    },
    {
      provider: anthropic,
      logo: 'anthropic',
      signIn: linkedBilling ? linkedBillingSignIn(linkedBilling, send) : null,
      apiKey: true,
      conditionsMet: [],
    },
    { provider: google, logo: 'gemini', signIn: null, apiKey: true, conditionsMet: [] },
    { provider: xai, logo: 'xai', signIn: null, apiKey: true, conditionsMet: [] },
    { provider: mistral, logo: 'mistral', signIn: null, apiKey: true, conditionsMet: [] },
  ]
  if (options.setting.ways.includes('opencode-go'))
    offered.push({
      provider: opencodeGo,
      logo: 'opencode',
      signIn: null,
      apiKey: true,
      subscription: true,
      conditionsMet: ['coding-agent'],
    })
  offered.push({
    provider: openrouter,
    logo: 'openrouter',
    signIn: openRouterSignIn(send),
    apiKey: true,
    conditionsMet: [],
    credit: openRouterCredit,
    preferredModel: 'openrouter/mistralai/mistral-5-nano',
  })
  return offered
}
