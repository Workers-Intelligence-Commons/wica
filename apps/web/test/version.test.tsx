// The version a person reads in Settings is the one the repository's package.json sets.

import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { WicaVersion } = await import('../src/screens/Settings.tsx')

test("Settings names the version of Wica the repository's package.json sets", async () => {
  const { version } = (await Bun.file(
    new URL('../../../package.json', import.meta.url),
  ).json()) as {
    version: string
  }
  expect(renderToStaticMarkup(<WicaVersion />)).toContain(`>Wica ${version}<`)
})
