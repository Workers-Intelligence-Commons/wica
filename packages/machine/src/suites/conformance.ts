import { expect, test } from 'bun:test'
import type { Suite } from './port.ts'
import { brokenPromises } from './properties.ts'

/** Runs the promises of `Suite` against each suite this runtime offers. */
export function suiteConformance(suites: readonly Suite[]): void {
  for (const suite of suites) {
    test(`suite ${suite.id} keeps the promises of Suite`, async () => {
      expect(await brokenPromises(suite)).toEqual([])
    })
  }
}
