import { expect, test } from 'bun:test'
import { contentSecurityPolicy } from '../scripts/csp.ts'

// The interface shares wica.app with the site on the official instance, and the API answers that
// origin with the person's cookies, so the page loads its own files and calls the server only
// (ADR 0042).
test("the interface's policy allows its own files, its styles, and the server it calls", () => {
  const own = contentSecurityPolicy('')
  expect(own).toContain("default-src 'self'")
  expect(own).toContain("script-src 'self'")
  expect(own).toContain("connect-src 'self'")
  expect(own).toContain("frame-ancestors 'none'")
  const named = contentSecurityPolicy('https://api.wica.app')
  expect(named).toContain("connect-src 'self' https://api.wica.app wss://api.wica.app")
  expect(named).not.toContain("connect-src 'self';")
})
