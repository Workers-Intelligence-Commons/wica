// What the closed frame writes at the top of every page Wica did not write (ADR 0059): a content
// policy that lets the page load nothing and reach nothing beyond the addresses Wica kept for it,
// none for a page an agent wrote. It comes first in the document, so it holds before anything of
// the page runs, and the page cannot take it back. Pure.

import type { PageAddresses } from '@workers-intelligence-commons/wica-client/api'

/** An origin as Wica keeps them: a scheme, a host or a wildcard on its left, a port. */
const ORIGIN =
  /^(https|wss):\/\/(\*\.)?[a-z0-9.-]+(:\d{1,5})?$|^(https|wss):\/\/\[[0-9a-f:.]+\](:\d{1,5})?$/u

/** The origins that are only that, so nothing else enters the policy. */
const origins = (list: readonly string[] | undefined) =>
  (list ?? []).filter((origin) => ORIGIN.test(origin))

const sources = (always: readonly string[], list: readonly string[]) => {
  const all = [...always, ...list]
  return all.length === 0 ? "'none'" : all.join(' ')
}

/**
 * The policy of a page that reaches `addresses`, or nothing when `null`. Inline scripts and styles
 * run, since a page brings its own; `webrtc 'block'` asks the browsers that know it to close direct
 * connections, which the frame checks before it lets a script run.
 */
export function pagePolicy(addresses: PageAddresses | null): string {
  const resource = origins(addresses?.resourceDomains)
  return [
    "default-src 'none'",
    `script-src ${sources(["'unsafe-inline'"], resource)}`,
    `style-src ${sources(["'unsafe-inline'"], resource)}`,
    `img-src ${sources(['data:', 'blob:'], resource)}`,
    `font-src ${sources(['data:'], resource)}`,
    `media-src ${sources(['data:', 'blob:'], resource)}`,
    `connect-src ${sources([], origins(addresses?.connectDomains))}`,
    `base-uri ${sources([], origins(addresses?.baseUriDomains))}`,
    "frame-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "manifest-src 'none'",
    "webrtc 'block'",
  ].join('; ')
}

/** The document the frame shows: the policy, then the page as it came. */
export function framedDocument(html: string, policy: string): string {
  const content = policy.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  // no translation: markup, which the browser reads.
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${content}"><meta name="referrer" content="no-referrer">${html}`
}
