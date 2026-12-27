// The providers Wica offers, in the order people prefer them, and each provider's ways in that
// order: a sign-in first where one exists, the API key last (ADR 0050). Their descriptions come
// from the SDK's multi-provider adapter; a way open only to a kind of application is offered only
// where the deployment turned it on, never by changing this code. Anthropic's linked billing is
// the official instance's own agreement, so it lives here and not in the SDK.

import {
  anthropic,
  type ConditionId,
  google,
  mistral,
  openai,
  opencodeGo,
  openrouter,
  type Provider,
  xai,
} from '@workers-intelligence-commons/multi-provider'
import { chatgptSignIn } from './sign-ins/chatgpt.ts'
import { type LinkedBillingApp, linkedBillingSignIn } from './sign-ins/linked-billing.ts'
import { openRouterSignIn } from './sign-ins/openrouter.ts'
import type { ProviderSignIn } from './sign-ins/sign-in.ts'

/** A provider as Wica offers it to the people who connect their access. */
export type OfferedProvider = {
  readonly provider: Provider
  /** Its logo in LobeHub's icon set, which the interface draws. */
  readonly logo: string | null
  /** The way people prefer, when the provider has a sign-in Wica runs. */
  readonly signIn: ProviderSignIn | null
  /** Whether it takes an API key, the last way. */
  readonly apiKey: boolean
  /** The conditions of its ways that this deployment meets (ADR 0050). */
  readonly conditionsMet: readonly ConditionId[]
  /** The model Wica takes first among those the provider reaches, when nobody chose one. */
  readonly preferredModel?: string
}

/**
 * The ways a deployment turns on. Each carries a condition of the provider's terms that the
 * operator declares this deployment meets; all are off unless set.
 */
export type ModelWays = {
  /**
   * OpenAI's ChatGPT plan, which OpenAI opens to open-source applications that run where their
   * user is: a Wica that a person runs on their own computer.
   */
  readonly chatgptPlan?: boolean
  /** OpenCode Go, which its terms open to coding agents that a person runs for their own use. */
  readonly opencodeGo?: boolean
  /** The official instance's OAuth app for Anthropic's linked billing (ADR 0015). */
  readonly linkedBilling?: LinkedBillingApp
}

export type OfferedProvidersOptions = {
  readonly ways: ModelWays
  /** Reaches the providers' sign-ins. */
  readonly fetch: typeof fetch
  readonly now: () => Date
}

/** The providers Wica offers on this deployment, the preferred first (ADR 0050). */
export function offeredProviders(options: OfferedProvidersOptions): OfferedProvider[] {
  const { ways } = options
  const send = { fetch: options.fetch }
  const offered: OfferedProvider[] = [
    {
      provider: openai,
      logo: 'openai',
      signIn: ways.chatgptPlan ? chatgptSignIn({ ...send, now: options.now }) : null,
      apiKey: true,
      conditionsMet: ways.chatgptPlan ? ['open-source-where-its-user-is'] : [],
    },
    {
      provider: anthropic,
      logo: 'anthropic',
      signIn: ways.linkedBilling ? linkedBillingSignIn(ways.linkedBilling, send) : null,
      apiKey: true,
      conditionsMet: [],
    },
    { provider: google, logo: 'gemini', signIn: null, apiKey: true, conditionsMet: [] },
    { provider: xai, logo: 'xai', signIn: null, apiKey: true, conditionsMet: [] },
    { provider: mistral, logo: 'mistral', signIn: null, apiKey: true, conditionsMet: [] },
  ]
  if (ways.opencodeGo)
    offered.push({
      provider: opencodeGo,
      logo: 'opencode',
      signIn: null,
      apiKey: true,
      conditionsMet: ['coding-agent'],
    })
  offered.push({
    provider: openrouter,
    logo: 'openrouter',
    signIn: openRouterSignIn(send),
    apiKey: true,
    conditionsMet: [],
    preferredModel: 'openrouter/mistralai/mistral-5-nano',
  })
  return offered
}
