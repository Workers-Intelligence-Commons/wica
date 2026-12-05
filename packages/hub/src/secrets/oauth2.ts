import type { OAuth2Client, OAuthMaterial, Refresh } from './port.ts'

/** The refresh token grant of RFC 6749, section 6, against `client.tokenUrl`. */
export function oauth2Refresh(client: OAuth2Client, send: typeof fetch, now: () => Date): Refresh {
  return async (current) => {
    if (current.refreshToken === null) throw new Error('the secret has no refresh token')
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: current.refreshToken,
      client_id: client.clientId,
    })
    if (client.clientSecret !== undefined) form.set('client_secret', client.clientSecret)
    const response = await send(client.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form,
    })
    const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>
    if (!response.ok || typeof answer.access_token !== 'string') {
      const code = typeof answer.error === 'string' ? answer.error : 'no access_token'
      throw new Error(`the token endpoint answered ${response.status}: ${code}`)
    }
    const next: OAuthMaterial = {
      kind: 'oauth',
      accessToken: answer.access_token,
      refreshToken:
        typeof answer.refresh_token === 'string' ? answer.refresh_token : current.refreshToken,
      expiresAt:
        typeof answer.expires_in === 'number'
          ? new Date(now().getTime() + answer.expires_in * 1000)
          : null,
    }
    return next
  }
}
