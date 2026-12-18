// Sign in with ChatGPT, in the direct flow OpenAI documents for open-source applications that run
// where their user is (https://developers.openai.com/siwc/token-sharing-open-source, read
// 2026-12-16). The first sign-in registers this installation through `dynamic_agent_client`, and
// OpenAI issues a client of its own, which every later sign-in and refresh use. The browser comes
// back to a loopback address only, so the sign-in works on a Wica that runs on the person's own
// computer. Wica checks the ID token and that the plan's use was granted before it keeps anything.
// ADR 0050 keeps this way off until the deployment declares it meets OpenAI's condition.

import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from 'jose'
import { challengeOf, randomToken } from '../../pkce.ts'
import { ok } from '../../result.ts'
import { type OAuthMaterial, RefreshRefused, type SecretMaterial } from '../../secrets/port.ts'
import { errorText, jsonOf, type ProviderSignIn, refused } from './sign-in.ts'

const AUTHORIZE = 'https://auth.openai.com/api/accounts/authorize'
const TOKEN = 'https://auth.openai.com/api/accounts/oauth/token'
const DISCOVERY = 'https://auth.openai.com/.well-known/openid-configuration'
/** The API the tokens are for, which the authorization, the exchange and each refresh name. */
const RESOURCE = 'https://api.openai.com/v1'
/** The scope that lets the token spend the person's ChatGPT plan. */
export const PLAN_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`
/** The client of a first sign-in, which registers this installation; never one to keep. */
const FIRST_CLIENT = 'dynamic_agent_client'
const AGENT_NAME = 'Wica'

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * The path OpenAI's own client gives as its return address, which Wica serves too: OpenAI asks
 * that only the port of the return address change from one sign-in to the next.
 */
export const CHATGPT_CALLBACK_PATH = '/auth/callback'

/**
 * The redirect address on `127.0.0.1`, which OpenAI asks for in place of `localhost`, or `null`
 * when Wica is not reached on the person's own computer.
 */
export function loopbackRedirect(redirectUrl: string): string | null {
  const url = new URL(redirectUrl)
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) return null
  url.hostname = '127.0.0.1'
  url.pathname = CHATGPT_CALLBACK_PATH
  return url.href
}

type Discovery = { issuer: string; jwks_uri: string; revocation_endpoint?: string }

async function discover(send: typeof fetch): Promise<Discovery> {
  const response = await send(DISCOVERY, { headers: { accept: 'application/json' } })
  const found = await jsonOf(response)
  if (!response.ok || typeof found.issuer !== 'string' || typeof found.jwks_uri !== 'string')
    throw new Error(`OpenAI's sign-in configuration could not be read (${response.status})`)
  return found as Discovery
}

const scopesOf = (answer: Record<string, unknown>): string[] =>
  typeof answer.scope === 'string' ? answer.scope.split(' ') : []

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** What the sign-in keeps beside the tokens, as the secret's `extra`. */
type Kept = {
  way: 'chatgpt-plan'
  clientId: string
  hostId: string
  idToken: string
  subject: string
  email?: string
}

const keptOf = (material: SecretMaterial | null): Partial<Kept> =>
  material?.kind === 'oauth' && material.extra?.way === 'chatgpt-plan'
    ? (material.extra as Partial<Kept>)
    : {}

const expiry = (answer: Record<string, unknown>, now: Date): Date | null =>
  typeof answer.expires_in === 'number' ? new Date(now.getTime() + answer.expires_in * 1000) : null

export type ChatGptSignInOptions = {
  readonly fetch: typeof fetch
  readonly now: () => Date
}

export function chatgptSignIn(options: ChatGptSignInOptions): ProviderSignIn {
  const send = options.fetch
  return {
    name: 'Sign in with ChatGPT',
    subscription: true,
    way: 'chatgpt-plan',

    async start(context) {
      const redirect = loopbackRedirect(context.redirectUrl)
      if (redirect === null)
        return refused(
          'ChatGPT sends you back to Wica on this computer, so its sign-in works only on a Wica that runs on your own computer.',
        )
      const kept = keptOf(context.existing)
      const hostId = kept.hostId ?? `urn:uuid:${context.installationId}`
      const verifier = randomToken()
      const nonce = randomToken()
      const url = new URL(AUTHORIZE)
      // As OpenAI's own client does (openai/sign-in-with-chatgpt-devkit, `packages/local/src/oauth.ts`):
      // no host identifier, which it sends only to an authorization deployment that accepts it, and
      // no saved ID token in an address the browser shows.
      url.search = new URLSearchParams({
        client_id: kept.clientId ?? FIRST_CLIENT,
        ...(kept.clientId === undefined ? { agent_name_hint: AGENT_NAME } : {}),
        ...(kept.email === undefined ? {} : { login_hint: kept.email }),
        response_type: 'code',
        redirect_uri: redirect,
        scope: SCOPES,
        resource: RESOURCE,
        state: context.state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: await challengeOf(verifier),
      }).toString()
      return ok({
        url: url.href,
        async finish(query) {
          const error = query.get('error')
          if (error === 'access_denied') return refused('You did not allow Wica to use ChatGPT.')
          if (error !== null) return refused(`ChatGPT refused the sign-in: ${error}.`)
          // A first sign-in learns its client from the callback; a later one keeps its own.
          const issued = query.get('client_id')
          if (kept.clientId !== undefined && issued !== null && issued !== kept.clientId)
            return refused('ChatGPT answered for another registration of Wica. Sign in again.')
          const clientId = kept.clientId ?? issued
          if (clientId === null || clientId === FIRST_CLIENT)
            return refused('ChatGPT did not finish registering Wica. Sign in again.')
          const code = query.get('code')
          if (code === null) return refused('ChatGPT sent no code back.')
          const response = await send(TOKEN, {
            method: 'POST',
            headers: {
              'content-type': 'application/x-www-form-urlencoded',
              accept: 'application/json',
            },
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id: clientId,
              code,
              code_verifier: verifier,
              redirect_uri: redirect,
              resource: RESOURCE,
            }),
          })
          const answer = await jsonOf(response)
          const accessToken = text(answer.access_token)
          const idToken = text(answer.id_token)
          if (!response.ok || accessToken === undefined || idToken === undefined)
            return refused(`ChatGPT refused the code: ${errorText(answer, response.status)}.`)
          // A valid ID token alone does not let Wica spend the plan.
          if (!scopesOf(answer).includes(PLAN_SCOPE))
            return refused(
              'ChatGPT did not allow Wica to use your plan. Sign in again and allow it, or use an API key.',
            )
          let subject: string
          let email: string | undefined
          try {
            const discovery = await discover(send)
            const jwks = (await (await send(discovery.jwks_uri)).json()) as JSONWebKeySet
            const { payload } = await jwtVerify(idToken, createLocalJWKSet(jwks), {
              issuer: discovery.issuer,
              audience: clientId,
              currentDate: options.now(),
            })
            if (payload.nonce !== nonce || typeof payload.sub !== 'string')
              return refused('ChatGPT sent back an identity for another sign-in.')
            subject = payload.sub
            email = text(payload.email)
          } catch (cause) {
            return refused(`Wica could not check the identity ChatGPT sent back: ${String(cause)}`)
          }
          if (kept.subject !== undefined && kept.subject !== subject)
            return refused(
              'You signed in to another ChatGPT account than the one connected. Disconnect it first.',
            )
          const extra: Kept = {
            way: 'chatgpt-plan',
            clientId,
            hostId,
            idToken,
            subject,
            ...(email === undefined ? {} : { email }),
          }
          const material: OAuthMaterial = {
            kind: 'oauth',
            accessToken,
            refreshToken: text(answer.refresh_token) ?? null,
            expiresAt: expiry(answer, options.now()),
            extra,
          }
          return ok(material)
        },
      })
    },

    // https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions, read
    // 2026-12-16: the issued client, the latest refresh token, the resource, and no scope.
    async refresh(current) {
      const kept = keptOf(current)
      if (current.refreshToken === null || kept.clientId === undefined)
        throw new RefreshRefused('the ChatGPT sign-in has no refresh token')
      const response = await send(TOKEN, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: kept.clientId,
          refresh_token: current.refreshToken,
          resource: RESOURCE,
        }),
      })
      const answer = await jsonOf(response)
      const accessToken = text(answer.access_token)
      if (!response.ok || accessToken === undefined) {
        const message = `ChatGPT answered ${errorText(answer, response.status)}`
        if (response.status === 400 || response.status === 401) throw new RefreshRefused(message)
        throw new Error(message)
      }
      if (typeof answer.scope === 'string' && !scopesOf(answer).includes(PLAN_SCOPE))
        throw new RefreshRefused('ChatGPT no longer lets Wica use the plan')
      const idToken = text(answer.id_token)
      return {
        kind: 'oauth',
        accessToken,
        refreshToken: text(answer.refresh_token) ?? current.refreshToken,
        expiresAt: expiry(answer, options.now()),
        extra: { ...current.extra, ...(idToken === undefined ? {} : { idToken }) },
      }
    },

    async credential(material) {
      if (material.kind !== 'oauth') throw new Error('a ChatGPT sign-in holds OAuth tokens')
      return material.accessToken
    },

    async revoke(material) {
      const kept = keptOf(material)
      if (material.kind !== 'oauth' || material.refreshToken === null || !kept.clientId) return
      const discovery = await discover(send)
      if (discovery.revocation_endpoint === undefined) return
      await send(discovery.revocation_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: material.refreshToken,
          token_type_hint: 'refresh_token',
          client_id: kept.clientId,
        }),
      })
    },
  }
}
