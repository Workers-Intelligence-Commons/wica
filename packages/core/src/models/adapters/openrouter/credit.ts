// What OpenRouter tells an ordinary key of the credit behind it: what is left of the key's own limit,
// and what the account has, which the keys of some organizations may not read.
// https://openrouter.ai/docs/api/reference/limits

import type { KeyCredit } from '../../port.ts'

const API = 'https://openrouter.ai/api/v1'
const TIMEOUT_MS = 10_000

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export async function openRouterCredit(key: string, send: typeof fetch): Promise<KeyCredit> {
  const read = async (path: string): Promise<Readonly<Record<string, unknown>>> => {
    try {
      const answer = await send(`${API}${path}`, {
        headers: { authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!answer.ok) return {}
      const body = (await answer.json()) as { readonly data?: unknown } | null
      return typeof body?.data === 'object' && body.data !== null
        ? (body.data as Readonly<Record<string, unknown>>)
        : {}
    } catch {
      return {}
    }
  }
  const [own, account] = await Promise.all([read('/key'), read('/credits')])
  const ofKey = isNumber(own.limit_remaining) ? own.limit_remaining : null
  const ofAccount =
    isNumber(account.total_credits) && isNumber(account.total_usage)
      ? Math.max(0, account.total_credits - account.total_usage)
      : null
  // What is left is whichever runs out first.
  if (ofKey !== null && (ofAccount === null || ofKey <= ofAccount))
    return { left: ofKey, of: 'key' }
  return ofAccount === null ? { left: null, of: null } : { left: ofAccount, of: 'account' }
}
