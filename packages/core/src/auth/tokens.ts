// Random tokens, their hashes, and the comparisons the module makes. Everything goes through
// WebCrypto, present on Workers, Node and Bun.

const encoder = new TextEncoder()

export const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')

/** A random 32-byte token, with a prefix that says what it opens. */
export const randomToken = (prefix: string): string =>
  `${prefix}_${base64Url(crypto.getRandomValues(new Uint8Array(32)))}`

export async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
}

export const hex = (bytes: Uint8Array): string =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

/** The hash a store keeps for a token, in hexadecimal. */
export async function hashToken(token: string): Promise<string> {
  return hex(await sha256(token))
}

/** `a` equals `b`, compared in constant time over their hashes. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)])
  let difference = 0
  for (let i = 0; i < x.length; i++) difference |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return difference === 0
}

/** The S256 challenge of a PKCE verifier (RFC 7636). */
export async function pkceChallenge(verifier: string): Promise<string> {
  return base64Url(await sha256(verifier))
}

/** The token a request carries in `Authorization: Bearer`. */
export function bearer(request: Request): string | undefined {
  const header = request.headers.get('authorization') ?? ''
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : undefined
}

/** Token prefixes, which tell the authenticator where to look a token up. */
export const PREFIX = {
  apiKey: 'wica_key',
  accessToken: 'wica_at',
  refreshToken: 'wica_rt',
  code: 'wica_code',
  session: 'wica_s',
  link: 'wica_link',
  /** A link that opens a Wicamarade or a channel (ADR 0085). */
  open: 'wica_open',
  scim: 'wica_scim',
  guest: 'wica_guest',
  clientSecret: 'wica_cs',
} as const

/** The secret in the address of a link that opens a Wicamarade or a channel (ADR 0087). */
export const newOpenToken = (): string => randomToken(PREFIX.open)

/** A token for the directory that manages the people (ADR 0081), with the hash Wica keeps of it. */
export async function newScimToken(): Promise<{ readonly token: string; readonly hash: string }> {
  const token = randomToken(PREFIX.scim)
  return { token, hash: await hashToken(token) }
}
