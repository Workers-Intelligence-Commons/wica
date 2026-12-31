// Why a service outside Wica did not answer as it should, in a sentence for the person who set it.
// The failures of the network, of a certificate and of an account have words of their own; what a
// service said itself is told as it said it.

/** The errors under `cause`, the deepest last: a failure of `fetch` only says that it failed. */
function under(cause: unknown): unknown[] {
  const found: unknown[] = []
  for (let at = cause; at !== undefined && at !== null && found.length < 5;) {
    found.push(at)
    const next = at as { cause?: unknown; previous?: unknown }
    at = next.cause ?? next.previous
  }
  return found
}

const KNOWN: readonly (readonly [RegExp, string])[] = [
  [/ENOTFOUND|EAI_AGAIN|getaddrinfo|FailedToOpenSocket/iu, 'cannot be found. Check its address.'],
  [
    /ECONNREFUSED|ConnectionRefused|Unable to connect|EHOSTUNREACH|ENETUNREACH/iu,
    'does not answer. Check its address and its port, and that it is running.',
  ],
  [
    /certificate|CERT_|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/iu,
    'has a certificate that Wica does not trust.',
  ],
  [
    /WRONG_VERSION_NUMBER|packet length|STARTTLS|starttls/u,
    'does not encrypt the connection this way. Choose another security.',
  ],
  [
    /timed? ?out|timeout|did not answer|ETIMEDOUT/iu,
    'did not answer in time. Check its address and its port.',
  ],
  [
    /\b535\b|EAUTH|AUTH exchange failed|AUTHNOTSUPPORTED|authentication|authorization\.(?:login|plain|cram)|bad credentials|status 40[13]/iu,
    'refuses the account, the password or the key.',
  ],
  [
    /NeedsSecretAgain/u,
    'needs its secret access key again, because Wica can no longer read the saved one. Give it once more.',
  ],
  [/InvalidAccessKeyId/u, 'does not know this access key ID.'],
  [/SignatureDoesNotMatch/u, 'refuses this secret access key.'],
  [/NoSuchBucket/u, 'does not exist at this address.'],
  [/AccessDenied/u, 'does not let this key write, read and remove files.'],
  [/EACCES|EPERM|EROFS/u, 'cannot be written to.'],
  [/ENOSPC|EDQUOT/u, 'is full.'],
]

/** What a cause says, or an empty text for one that says nothing a person could read. */
function textOf(cause: unknown): string {
  if (cause instanceof Error) return cause.message
  if (typeof cause !== 'object' || cause === null) return String(cause ?? '')
  const { message } = cause as { message?: unknown }
  return typeof message === 'string' ? message : ''
}

/** `what`, such as "The bucket archives", then why it does not work. */
export function sentence(what: string, cause: unknown): string {
  const causes = under(cause)
  const all = causes
    .map((it) => {
      const { code, name } = Object(it) as { code?: unknown; name?: unknown }
      return `${code ?? ''} ${name ?? ''} ${textOf(it)}`
    })
    .join(' ')
  const known = KNOWN.find(([pattern]) => pattern.test(all))
  if (known) return `${what} ${known[1]}`
  const said = (causes.map(textOf).findLast((text) => text.trim() !== '') ?? '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 200)
    .replace(/[.\s]+$/u, '')
  return said === '' ? `${what} does not work.` : `${what} does not work. It said: ${said}.`
}
