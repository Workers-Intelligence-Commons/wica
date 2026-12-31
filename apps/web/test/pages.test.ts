// The one closed frame (ADR 0059), in what holds without a browser: no other part of the interface
// makes a frame; the policy at the top of a page lets it reach only the addresses Wica kept for it;
// and a page sends one message per act of the person, makes a set number of calls on its own, and
// learns whether the person acts now, which an agreement needs.

import { expect, test } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FREE_CALLS, pageLimits } from '../src/pages/limits.ts'
import { framedDocument, pagePolicy } from '../src/pages/policy.ts'

const src = fileURLToPath(new URL('../src', import.meta.url))
const FRAME = 'pages/PageFrame.tsx'

async function sources(folder: string): Promise<string[]> {
  const found: string[] = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) found.push(...(await sources(path)))
    else if (/\.(tsx?|jsx?|html)$/u.test(entry.name)) found.push(path)
  }
  return found
}

test('no part of the interface but the closed frame makes a frame', async () => {
  const makers: string[] = []
  for (const path of await sources(src)) {
    const text = await readFile(path, 'utf8')
    // A frame's element in JSX or HTML, one made by script, or a page given to one.
    if (
      /<(iframe|frame|embed|object|portal|fencedframe)\b|createElement\(\s*['"`](iframe|frame|embed|object|portal|fencedframe)|\bsrcdoc\b/u.test(
        text,
      )
    )
      makers.push(relative(src, path))
  }
  expect(makers).toEqual([FRAME])
})

/** The sources a directive of `policy` allows. */
const allowed = (policy: string, directive: string) =>
  policy
    .split(';')
    .map((part) => part.trim().split(/\s+/u))
    .find(([name]) => name === directive)
    ?.slice(1) ?? []

test("a page a Wicamarade wrote reaches no address; a Connector's page only those Wica kept", () => {
  const none = pagePolicy(null)
  for (const directive of ['connect-src', 'frame-src', 'worker-src', 'form-action', 'base-uri'])
    expect([directive, allowed(none, directive)]).toEqual([directive, ["'none'"]])
  expect(allowed(none, 'default-src')).toEqual(["'none'"])
  for (const directive of ['script-src', 'style-src', 'img-src', 'font-src', 'media-src'])
    expect(allowed(none, directive).filter((source) => source.includes('://'))).toEqual([])

  const kept = pagePolicy({
    connectDomains: ['https://api.calendar.test', "https://evil.test; script-src 'unsafe-eval'"],
    resourceDomains: ['https://cdn.calendar.test', 'http://plain.test'],
    frameDomains: ['https://frames.calendar.test'],
    baseUriDomains: [],
  })
  expect(allowed(kept, 'connect-src')).toEqual(['https://api.calendar.test'])
  expect(allowed(kept, 'script-src')).toEqual(["'unsafe-inline'", 'https://cdn.calendar.test'])
  expect(allowed(kept, 'frame-src')).toEqual(["'none'"])
  expect(kept).not.toContain('evil')
  expect(kept).not.toContain('unsafe-eval')
})

test('the policy comes before anything of the page, whatever the page holds', () => {
  const page =
    '<meta http-equiv="Content-Security-Policy" content="default-src *"><script>1</script>'
  const document = framedDocument(page, pagePolicy(null))
  const policyAt = document.indexOf("default-src 'none'")
  expect(policyAt).toBeGreaterThan(0)
  expect(policyAt).toBeLessThan(document.indexOf('<script>'))
  expect(policyAt).toBeLessThan(document.indexOf('default-src *'))
})

test('a page sends one message each time the person acts in it, and none while they do not', () => {
  let acting = false
  const limits = pageLimits(() => acting)
  expect(limits.message()).toBe(false)
  acting = true
  expect(limits.message()).toBe(true)
  expect(limits.message()).toBe(false)
  acting = false
  expect(limits.message()).toBe(false)
  acting = true
  expect(limits.message()).toBe(true)
})

test('a page makes a set number of calls on its own; the person acting lets it go on, and says so', () => {
  let acting = false
  const limits = pageLimits(() => acting)
  const alone = Array.from({ length: FREE_CALLS + 2 }, () => limits.call())
  expect(alone.filter((call) => call.allowed)).toHaveLength(FREE_CALLS)
  expect(alone.every((call) => !call.acted)).toBe(true)
  acting = true
  expect(limits.call()).toEqual({ acted: true, allowed: true })
})
