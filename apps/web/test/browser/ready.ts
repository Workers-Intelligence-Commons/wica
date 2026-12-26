// A press of a test comes as a person's does: once what has just come on the screen takes one
// (ui/replaced.ts). The guard itself is tested in stories.browser.ts, with presses that come sooner.

import type { Locator, Page } from 'playwright-core'

/** Waits until nothing on the page is too new to be pressed. */
export const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('[data-fresh]') === null)

/** Presses once what holds it is ready. */
export async function press(target: Locator) {
  await target.waitFor()
  await ready(target.page())
  await target.click()
}
