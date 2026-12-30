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

/** Opens the menu "New…" under the list of rooms and chooses `what` in it, such as "New channel". */
export async function makesNew(page: Page, what: string) {
  await press(page.getByRole('button', { name: 'New…', exact: true }))
  await press(page.getByRole('dialog', { name: 'New…' }).getByRole('button', { name: what }))
}

/** Begins a new Wicamarade: at the door of the hall, or in the menu of the list on a phone. */
export async function makesWicamarade(page: Page) {
  const door = page.getByRole('button', { name: /^(New Wicamarade|Make your first)/u }).first()
  const menu = page.getByRole('button', { name: 'New…', exact: true })
  await door.or(menu).first().waitFor()
  await ((await door.count()) > 0 ? press(door) : makesNew(page, 'New Wicamarade'))
}

/** Goes to the message field of a room, which on a phone then shows its model, files and buttons. */
export async function atField(page: Page) {
  await press(page.locator('.wica-room-body .wica-composer .wic-composer-field'))
  await page.waitForFunction(() => document.querySelector('.wica-folded') === null)
  await ready(page)
}

/** Opens "Tidy" in the menu of a room that is open: favorites, folder and hiding. */
export const tidies = (page: Page) => press(page.getByRole('button', { name: 'Tidy', exact: true }))
