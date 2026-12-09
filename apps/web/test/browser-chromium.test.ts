// The browser checks run the Chromium installed on the computer and never download one, so a
// computer without it gets a clear error rather than a download or a failure deep in Playwright.

import { describe, expect, test } from 'bun:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { findChromium } from './browser/check.ts'

describe('the Chromium of the browser checks', () => {
  test('is the one WICA_CHROMIUM names', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'wica-chromium-'))
    const program = join(folder, 'my-chrome')
    await writeFile(program, '')
    expect(findChromium({ WICA_CHROMIUM: program, PATH: '' })).toBe(program)
  })

  test('is found on the PATH under one of its usual names', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'wica-chromium-'))
    await writeFile(join(folder, 'chromium'), '')
    expect(findChromium({ PATH: folder })).toBe(join(folder, 'chromium'))
  })

  test('missing, stops with an error that says what to install', () => {
    expect(() => findChromium({ PATH: '' })).toThrow(/found no Chromium\. Install Chromium/u)
    expect(() => findChromium({ WICA_CHROMIUM: '/no/such/chrome', PATH: '' })).toThrow(
      'WICA_CHROMIUM names /no/such/chrome, which does not exist.',
    )
  })
})
