// Anthropic's linked billing, which only the official instance offers, through the OAuth app it
// registered in the Claude Console (ADR 0050, 0015). A person, an organization or the instance
// links their Claude organization once; from then on the instance's operator service account
// sends their requests, naming the user profile Wica created for them, and Anthropic bills their
// organization (https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing and
// its pages on setting up the app, linking a customer and managing customers, read 2026-12-16).
// Wica bills only as the operator, so it keeps the link and the profile, not the customer's own
// tokens: a sign-in's secret whose token is the connection, which never expires. The operator proves itself through workload identity federation, which an
// administrator configures.

import { challengeOf, randomToken } from '../../../pkce.ts'
import { fail, ok, type Result } from '../../../result.ts'
import type { OAuthMaterial, SecretMaterial } from '../../../secrets/port.ts'
import { ownerKey } from '../../../orgs/port.ts'
import { type ProviderSignIn, refused, type SignInRefused } from '../../port.ts'
import { errorCode, errorText, jsonOf } from '../../sign-in.ts'

const AUTH = 'https://auth.claude.com'
const API = 'https://api.anthropic.com'
const API_VERSION = '2026-10-21'
/** The issuer a callback from Claude names. */
const ISSUER = 'https://identity.anthropic.com/users'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'

/**
 * The official instance's registration of its OAuth app, and how its back end proves itself. Both
 * functions return a fresh token at each call, since the identity provider's tokens rotate.
 */
export type LinkedBillingApp = {
  /** The app's client ID, `clid_…`. */
  readonly clientId: string
  /** A client assertion, the JWT the identity provider issues for the app's expected audience. */
  readonly clientAssertion: () => Promise<string>
  /** An access token of the operator service account, from workload identity federation. */
  readonly operatorToken: () => Promise<string>
}

/** What the secret of a link holds beside the connection: the profile it bills. */
type Link = { readonly way: 'linked-billing'; readonly userProfileId: string }

const linkOf = (material: SecretMaterial | null): Link | null =>
  material?.kind === 'oauth' &&
  material.extra?.way === 'linked-billing' &&
  typeof material.extra.userProfileId === 'string'
    ? { way: 'linked-billing', userProfileId: material.extra.userProfileId }
    : null

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json' },
  body: JSON.stringify(body),
})

export function linkedBillingSignIn(
  app: LinkedBillingApp,
  options: { readonly fetch: typeof fetch },
): ProviderSignIn {
  const send = options.fetch
  const client = async () => ({
    client_id: app.clientId,
    client_assertion_type: ASSERTION_TYPE,
    client_assertion: await app.clientAssertion(),
  })

  /** A user profile for the owner, created by the operator; the earlier one when it relinks. */
  async function profileFor(
    owner: Parameters<ProviderSignIn['start']>[0]['owner'],
    existing: SecretMaterial | null,
  ): Promise<Result<string, SignInRefused>> {
    const linked = linkOf(existing)
    if (linked) return ok(linked.userProfileId)
    const key = ownerKey(owner)
    const response = await send(`${API}/v1/user_profiles`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await app.operatorToken()}`,
        'anthropic-version': API_VERSION,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ name: `Wica ${key}`, external_user_details: { reference_id: key } }),
    })
    const answer = await jsonOf(response)
    if (!response.ok || typeof answer.id !== 'string')
      return fail({
        _tag: 'SignInRefused',
        reason: `Anthropic did not create the profile to bill: ${errorText(answer, response.status)}.`,
      })
    return ok(answer.id)
  }

  return {
    name: 'Link your Claude organization',
    subscription: false,
    way: 'linked-billing',

    async start(context) {
      const profile = await profileFor(context.owner, context.existing)
      if (!profile.ok) return profile
      const verifier = randomToken()
      // A pushed authorization request: the details go from Wica to Claude, not through the browser.
      const pushed = await send(
        `${AUTH}/v1/oauth/par`,
        json({
          response_type: 'code',
          redirect_uri: context.redirectUrl,
          scope: 'billing:attribution',
          connection_type: 'organization_shared',
          connection_auth_target: 'platform',
          user_profile_id: profile.value,
          state: context.state,
          code_challenge: await challengeOf(verifier),
          code_challenge_method: 'S256',
          ...(await client()),
        }),
      )
      const answer = await jsonOf(pushed)
      if (!pushed.ok || typeof answer.request_uri !== 'string')
        return refused(`Claude refused to start the link: ${errorText(answer, pushed.status)}.`)
      const url = new URL(`${AUTH}/oauth/authorize`)
      url.search = new URLSearchParams({
        client_id: app.clientId,
        request_uri: answer.request_uri,
      }).toString()
      return ok({
        url: url.href,
        async finish(query) {
          if (query.get('iss') !== ISSUER)
            return refused('The answer did not come from Claude. Link your organization again.')
          const error = query.get('error')
          if (error !== null)
            return refused(`Claude did not link your organization: ${errorCode(error)}.`)
          const code = query.get('code')
          if (code === null) return refused('Claude sent no code back.')
          const exchanged = await send(
            `${AUTH}/v1/oauth/token`,
            json({
              grant_type: 'authorization_code',
              code,
              code_verifier: verifier,
              redirect_uri: context.redirectUrl,
              ...(await client()),
            }),
          )
          const tokens = await jsonOf(exchanged)
          if (!exchanged.ok || typeof tokens.connection_id !== 'string')
            return refused(`Claude refused the code: ${errorText(tokens, exchanged.status)}.`)
          const link: Link = { way: 'linked-billing', userProfileId: profile.value }
          const material: OAuthMaterial = {
            kind: 'oauth',
            accessToken: tokens.connection_id,
            refreshToken: null,
            expiresAt: null,
            extra: link,
          }
          return ok(material)
        },
      })
    },

    credential: () => app.operatorToken(),

    context(material) {
      const linked = linkOf(material)
      if (!linked) throw new Error('the secret holds no link to a Claude organization')
      return { userProfileId: linked.userProfileId }
    },

    async revoke(material) {
      if (material.kind !== 'oauth' || !linkOf(material)) return
      await send(
        `${AUTH}/v1/oauth/revoke`,
        json({ connection_id: material.accessToken, ...(await client()) }),
      )
    },
  }
}

/** How the operator service account authenticates, as its federation rule says. */
export type WorkloadIdentity = {
  /** A fresh JWT of the deployment's identity provider, for the rule's audience. */
  readonly identityToken: () => Promise<string>
  readonly federationRuleId: string
  readonly organizationId: string
  readonly serviceAccountId: string
  /** Needed when the rule covers more than one workspace. */
  readonly workspaceId?: string
}

/**
 * The operator's access token, exchanged for the identity provider's JWT (RFC 7523) and kept until
 * two minutes before it expires
 * (https://platform.claude.com/docs/en/manage-claude/workload-identity-federation, read
 * 2026-12-16).
 */
export function workloadIdentityToken(
  identity: WorkloadIdentity,
  options: { readonly fetch: typeof fetch; readonly now: () => Date },
): () => Promise<string> {
  let held: { token: string; until: number } | null = null
  let pending: Promise<string> | null = null
  const exchange = async () => {
    const response = await options.fetch(
      `${API}/v1/oauth/token`,
      json({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: await identity.identityToken(),
        federation_rule_id: identity.federationRuleId,
        organization_id: identity.organizationId,
        service_account_id: identity.serviceAccountId,
        ...(identity.workspaceId === undefined ? {} : { workspace_id: identity.workspaceId }),
      }),
    )
    const answer = await jsonOf(response)
    if (!response.ok || typeof answer.access_token !== 'string')
      throw new Error(
        `Anthropic refused the instance's identity: ${errorText(answer, response.status)}`,
      )
    const lifetime = typeof answer.expires_in === 'number' ? answer.expires_in : 60
    held = {
      token: answer.access_token,
      until: options.now().getTime() + Math.max(0, lifetime - 120) * 1000,
    }
    return answer.access_token
  }
  return () => {
    if (held && options.now().getTime() < held.until) return Promise.resolve(held.token)
    pending ??= exchange().finally(() => {
      pending = null
    })
    return pending
  }
}
