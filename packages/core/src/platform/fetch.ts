/**
 * The `fetch` of the platform, for modules that call it as a field of what they are given:
 * Cloudflare refuses to run its own on any object but the global one.
 */
export const platformFetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) =>
  fetch(input, init)) as typeof fetch
