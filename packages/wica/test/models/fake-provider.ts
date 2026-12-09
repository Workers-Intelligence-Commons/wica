// A pi-ai provider for tests, on pi-ai's faux provider: it answers with text written in advance,
// takes the key its caller stored, may offer a sign-in, and records the key of each call.

import {
  createProvider,
  envApiKeyAuth,
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  type OAuthAuth,
} from '@earendil-works/pi-ai'

export function recordingProvider(
  options: {
    readonly oauth?: OAuthAuth
    /** What a million tokens of each kind of its model cost, in US dollars; nothing when absent. */
    readonly cost?: { input: number; output: number; cacheRead: number; cacheWrite: number }
  } = {},
) {
  const handle = fauxProvider(
    options.cost ? { models: [{ id: 'faux-priced', cost: options.cost }] } : {},
  )
  handle.setResponses(
    Array.from({ length: 10 }, () => fauxAssistantMessage([fauxText('From the provider.')])),
  )
  /** The key, or the token, each call was given. */
  const keys: (string | undefined)[] = []
  const model = handle.getModel()
  const provider = createProvider({
    id: model.provider,
    name: 'Faux',
    auth: {
      apiKey: envApiKeyAuth('Faux key', []),
      ...(options.oauth ? { oauth: options.oauth } : {}),
    },
    models: handle.models,
    api: {
      stream: (m, context, o) => handle.provider.stream(m, context, o),
      streamSimple: (m, context, o) => {
        keys.push(o?.apiKey)
        return handle.provider.streamSimple(m, context, o)
      },
    },
  })
  return {
    keys,
    provider,
    model,
    name: `${model.provider}/${model.id}`,
    secretName: `model:${model.provider}`,
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The code the fake sign-in's provider shows once the person signed in on its site. */
export const GOOD_CODE = 'good-code#state'

/**
 * A subscription sign-in like Anthropic's: it asks which method to use, offers a code to copy for a
 * server that is not on the person's computer, and gives a token with an account of its own,
 * which each call carries. `refreshes` records each refresh, which rotates the tokens. Like
 * ChatGPT's, it asks for the installation's identifier, a UUID, and `deviceIds` records each one.
 */
export function fakeSubscription(options: { readonly expiresInMs?: number } = {}) {
  const refreshes: string[] = []
  const deviceIds: string[] = []
  const expires = () => Date.now() + (options.expiresInMs ?? 3_600_000)
  const oauth: OAuthAuth = {
    name: 'Faux (subscription)',
    isSubscription: true,
    async login(interaction, loginOptions) {
      // pi-ai's ChatGPT sign-in throws this before anything else when it gets no identifier.
      const deviceId = loginOptions?.getDeviceId?.() ?? ''
      if (!UUID.test(deviceId)) throw new Error('Sign in requires a device ID (UUID)')
      deviceIds.push(deviceId)
      const method = await interaction.prompt({
        type: 'select',
        message: 'How do you sign in?',
        options: [
          { id: 'browser', label: 'Browser' },
          { id: 'copy_code', label: 'Copy a code' },
        ],
      })
      if (method !== 'copy_code') throw new Error('the browser cannot come back to a server')
      interaction.notify({ type: 'auth_url', url: 'https://faux.example/authorize' })
      const code = await interaction.prompt({
        type: 'manual_code',
        message: 'Paste the code',
        signal: interaction.signal,
      })
      if (code !== GOOD_CODE) throw new Error('The provider refused the code.')
      return {
        type: 'oauth',
        access: 'access-1',
        refresh: 'refresh-1',
        expires: expires(),
        account: 'acc',
      }
    },
    async refresh(credential) {
      refreshes.push(credential.refresh)
      await Bun.sleep(20)
      const n = refreshes.length + 1
      return { ...credential, access: `access-${n}`, refresh: `refresh-${n}`, expires: expires() }
    },
    async toAuth(credential) {
      return { apiKey: `${credential.access}@${String(credential.account)}` }
    },
  }
  return { oauth, refreshes, deviceIds }
}
