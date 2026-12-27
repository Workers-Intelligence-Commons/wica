// The proof key of an OAuth sign-in (RFC 7636), shared by every sign-in Wica runs itself: the
// Connectors' registered clients and the providers of models.

/** Bytes in the base64url alphabet, without padding. */
export const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')

/** A random value of 32 bytes, such as a PKCE verifier, a state or a nonce. */
export const randomToken = (): string => base64Url(crypto.getRandomValues(new Uint8Array(32)))

/** The S256 challenge of a PKCE verifier. */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}
