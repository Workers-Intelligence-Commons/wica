// What the sign-ins to the providers share (ADR 0050): how they read a stored credential, and an
// OAuth answer.

import type { SecretMaterial } from '../secrets/port.ts'

/**
 * A second path where a sign-in may come back, for a provider that lets only the port of a loopback
 * address change, as OpenAI's own client does.
 */
export const LOOPBACK_CALLBACK_PATH = '/auth/callback'

/** The way a stored credential calls through: an API key, or the one its sign-in wrote. */
export function wayOf(material: SecretMaterial): string {
  if (material.kind === 'key') return 'api-key'
  const way = material.extra?.way
  return typeof way === 'string' ? way : ''
}

/** The JSON object of a response, or an empty one when its body is not one. */
export async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => ({}))
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {}
}

/** The code of an OAuth error, such as `invalid_grant`; `an unknown error` for any other text. */
export const errorCode = (value: unknown): string =>
  typeof value === 'string' && /^[a-z_]{1,64}$/u.test(value) ? value : 'an unknown error'

/**
 * Why an OAuth answer is an error: its code or its status, never its own words, which may repeat
 * what Wica sent (ADR 0013).
 */
export const errorText = (answer: Record<string, unknown>, status: number): string =>
  typeof answer.error === 'string' ? errorCode(answer.error) : `status ${status}`
