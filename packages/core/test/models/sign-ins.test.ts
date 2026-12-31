import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { chatgptSignIn, PLAN_SCOPE } from '../../src/models/adapters/chatgpt/sign-in.ts'
import { linkedBillingSignIn } from '../../src/models/adapters/linked-billing/sign-in.ts'
import { openRouterSignIn } from '../../src/models/adapters/openrouter/sign-in.ts'
import { providerSignInConformance } from '../../src/models/conformance.ts'
import { fakeNet, json, type Sent } from './fake-net.ts'

const refusedCode = () => json({ error: 'invalid_grant' }, 400)
const field = (sent: Sent, name: string) => new URLSearchParams(sent.body).get(name)
const received = (net: ReturnType<typeof fakeNet>) => () =>
  net.sent.map((sent) => `${sent.url.href} ${sent.body}`).join('\n')

providerSignInConformance({
  chatgpt: async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    let nonce = ''
    const net = fakeNet({
      'GET https://auth.openai.com/.well-known/openid-configuration': () =>
        json({ issuer: 'https://auth.openai.com', jwks_uri: 'https://auth.openai.com/jwks' }),
      'GET https://auth.openai.com/jwks': async () =>
        json({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }] }),
      'POST https://auth.openai.com/api/accounts/oauth/token': async (sent) =>
        field(sent, 'code') === 'bad'
          ? refusedCode()
          : json({
              access_token: 'plan-access',
              refresh_token: 'plan-refresh',
              expires_in: 3600,
              scope: PLAN_SCOPE,
              id_token: await new SignJWT({ nonce })
                .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
                .setIssuer('https://auth.openai.com')
                .setAudience('client-of-this-wica')
                .setSubject('user-ada')
                .setIssuedAt()
                .setExpirationTime('1h')
                .sign(privateKey),
            }),
    })
    return {
      signIn: chatgptSignIn({ fetch: net.fetch, now: () => new Date() }),
      redirectUrl: 'http://localhost:4000/api/models/callback',
      back: (url) => {
        nonce = new URL(url).searchParams.get('nonce') ?? ''
        return { client_id: 'client-of-this-wica' }
      },
      received: received(net),
    }
  },
  openrouter: async () => {
    const net = fakeNet({
      'POST https://openrouter.ai/api/v1/auth/keys': (sent) =>
        (JSON.parse(sent.body) as { code: string }).code === 'bad'
          ? refusedCode()
          : json({ key: 'sk-or-signed-in' }),
    })
    return {
      signIn: openRouterSignIn({ fetch: net.fetch }),
      redirectUrl: 'https://wica.example.org/api/models/callback',
      back: () => ({}),
      received: received(net),
    }
  },
  'linked-billing': async () => {
    const net = fakeNet({
      'POST https://api.anthropic.com/v1/user_profiles': () => json({ id: 'uprof_1' }),
      'POST https://auth.claude.com/v1/oauth/par': () => json({ request_uri: 'urn:request:1' }),
      'POST https://auth.claude.com/v1/oauth/token': (sent) =>
        (JSON.parse(sent.body) as { code: string }).code === 'bad'
          ? refusedCode()
          : json({ connection_id: 'conn_1' }),
      'POST https://auth.claude.com/v1/oauth/revoke': () => json({}),
    })
    return {
      signIn: linkedBillingSignIn(
        {
          clientId: 'clid_1',
          clientAssertion: async () => 'assertion',
          operatorToken: async () => 'operator-token',
        },
        { fetch: net.fetch },
      ),
      redirectUrl: 'https://wica.example.org/api/models/callback',
      back: () => ({ iss: 'https://identity.anthropic.com/users' }),
      received: received(net),
    }
  },
})
