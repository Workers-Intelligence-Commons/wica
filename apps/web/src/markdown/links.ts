// The addresses a reply may link to. A model writes what it reads, which may come from anyone, so a
// link opens only a web page or an email: never a script, a file of the device or a data address.

const ALLOWED = new Set(['http:', 'https:', 'mailto:'])

/** The address to link to, or null when the reply's link must stay plain text. */
export function safeHref(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    // A relative address has no meaning in a reply.
    return null
  }
  return ALLOWED.has(parsed.protocol) ? parsed.href : null
}
