// OpenRouter's sign-in, OAuth with PKCE that ends in an API key of the person
// (https://openrouter.ai/docs/use-cases/oauth-pkce, read 2026-12-16). OpenRouter needs no client
// registered beforehand: Wica names itself through the key's label and the address it comes back
// to. The key then calls OpenRouter as any key does; Wica keeps it as a sign-in's secret, with no
// expiry and nothing to refresh, so the interface shows that it came from a sign-in.

import { challengeOf, randomToken } from '../../../pkce.ts'
import { ok } from '../../../result.ts'
import type { OAuthMaterial } from '../../../secrets/port.ts'
import { type ProviderSignIn, refused } from '../../port.ts'
import { errorText, jsonOf } from '../../sign-in.ts'

const AUTHORIZE = 'https://openrouter.ai/auth'
const KEYS = 'https://openrouter.ai/api/v1/auth/keys'

export function openRouterSignIn(options: { readonly fetch: typeof fetch }): ProviderSignIn {
  return {
    name: 'Sign in with OpenRouter',
    subscription: false,
    way: 'api-key',

    async start(context) {
      const verifier = randomToken()
      const url = new URL(AUTHORIZE)
      url.search = new URLSearchParams({
        callback_url: context.redirectUrl,
        code_challenge: await challengeOf(verifier),
        code_challenge_method: 'S256',
        state: context.state,
        key_label: 'Wica',
      }).toString()
      return ok({
        url: url.href,
        async finish(query) {
          const code = query.get('code')
          if (code === null) return refused('OpenRouter sent no code back.')
          const response = await options.fetch(KEYS, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
              code,
              code_verifier: verifier,
              code_challenge_method: 'S256',
            }),
          })
          const answer = await jsonOf(response)
          if (!response.ok || typeof answer.key !== 'string')
            return refused(`OpenRouter refused the code: ${errorText(answer, response.status)}.`)
          const material: OAuthMaterial = {
            kind: 'oauth',
            accessToken: answer.key,
            refreshToken: null,
            expiresAt: null,
            extra: { way: 'api-key' },
          }
          return ok(material)
        },
      })
    },

    async credential(material) {
      return material.kind === 'oauth' ? material.accessToken : material.key
    },
  }
}
