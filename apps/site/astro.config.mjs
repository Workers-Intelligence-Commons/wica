// The site of the official instance, which wica.app serves outside /space (ADR 0042). Astro builds
// it as static files, and the design system's tokens, marks and the crab of `packages/crab` are
// drawn once, at the build: the site runs no script of its own.

import { writeFile } from 'node:fs/promises'
import react from '@astrojs/react'
import { defineConfig } from 'astro/config'

/**
 * The policy the site's host sends with every file (ADR 0042). The site shares wica.app with the
 * interface, whose pages may call the API with the person's cookies, so the site loads nothing but
 * its own files and calls nothing.
 */
const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ')

/** Writes that policy where Cloudflare's `_headers` file reads it, next to the files built. */
const policy = () => ({
  name: 'the-site-policy',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      await writeFile(new URL('_headers', dir), `/*\n  Content-Security-Policy: ${POLICY}\n`)
    },
  },
})

export default defineConfig({
  // No stylesheet is inlined, so the policy allows no inline style.
  build: { inlineStylesheets: 'never' },
  integrations: [react(), policy()],
})
