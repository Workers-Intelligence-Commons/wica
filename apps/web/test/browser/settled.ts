// When a page of a browser test is ready to be measured.

import type { Page } from 'playwright-core'

/**
 * Waits until the page has drawn and nothing moves: its title shown, fonts loaded, no animation
 * running. On a slow computer the title comes long after the page loaded. One that has not come
 * after `titleMs` is left for the measures to report.
 */
export async function settled(page: Page, titleMs = 10_000) {
  await page.waitForLoadState('load')
  await page
    .locator('h1, [role="heading"][aria-level="1"]')
    .first()
    .waitFor({ state: 'attached', timeout: titleMs })
    .catch(() => undefined)
  await page.evaluate(async () => {
    await document.fonts.ready
    // An animation that never ends, such as a working crab's, or that follows the scrolling, such as
    // a step leaving under a line, is not waited for.
    const ending = document
      .getAnimations()
      .filter((a) => a.timeline instanceof DocumentTimeline)
      .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.all(ending.map((a) => a.finished.catch(() => undefined)))
  })
  await page.waitForTimeout(150)
}
