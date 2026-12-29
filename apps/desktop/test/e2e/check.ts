import type { Page } from 'playwright-core'
import type { Screen } from './screen.ts'

export type Stage = {
  readonly screen: Screen
  /** One thing that must hold, named as a person would say it. */
  readonly step: (what: string, does: () => Promise<void>) => Promise<void>
  /** Keeps what a page shows, for a person to look at. */
  readonly picture: (page: Page, name: string) => Promise<void>
}
export type Scenario = (stage: Stage) => Promise<void>

export function check(holds: boolean, what: string): asserts holds {
  if (!holds) throw new Error(`This does not hold: ${what}`)
}
