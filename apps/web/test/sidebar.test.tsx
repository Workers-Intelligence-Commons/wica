// The list of rooms as the web build draws it: React Native for Web stands in for React Native, as
// Expo's web export does.

import { plugin } from 'bun'
import { expect, test } from 'bun:test'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { crab } from '@workers-intelligence-commons/wica-crab'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

plugin({
  name: 'react-native for the web',
  setup(build) {
    const web = Bun.resolveSync('react-native-web', import.meta.dir)
    build.onLoad({ filter: /\/node_modules\/react-native\/index\.js$/u }, () => ({
      contents: `export * from ${JSON.stringify(web)}`,
      loader: 'js',
    }))
  },
})

const { WicamaradeRow } = await import('../src/shell/RoomList.tsx')
const { WicaProvider } = await import('@workers-intelligence-commons/wica-react')

/** A client whose requests never answer: the list draws without Wica. */
const unanswered = createWicaClient({ url: 'http://wica.test', fetch: () => new Promise(() => {}) })
const html = (row: ReactNode) =>
  renderToStaticMarkup(<WicaProvider client={unanswered}>{row}</WicaProvider>)

/** The points of every polygon of an SVG text, in order. */
const points = (svg: string) => [...svg.matchAll(/points="([^"]+)"/gu)].map((m) => m[1])

/** The page an agent of the list renders to, named Rosa whatever its id. */
const itemOf = (id: string) =>
  html(<WicamaradeRow agent={{ id, name: 'Rosa', stopped: false }} current={false} depth={0} />)

test('an agent of the list shows its own crab before its name, hidden from screen readers', () => {
  const row = itemOf('agt_3c6ef362')
  const svg = /<svg[^>]*class="wica-crab"[\s\S]*?<\/svg>/u.exec(row)?.[0] ?? ''
  expect(points(svg)).toEqual(points(crab('agt_3c6ef362', { size: 28 })))
  expect(svg).toContain('aria-hidden="true"')
  expect(row.indexOf('wica-crab')).toBeLessThan(row.indexOf('>Rosa<'))
})

test('the current row draws its crab on its own scrap, so its ochre stays seen on the ochre strip', () => {
  const row = html(
    <WicamaradeRow
      agent={{ id: 'agt_3c6ef362', name: 'Rosa', stopped: false }}
      current
      depth={0}
    />,
  )
  const svg = /<svg[^>]*class="wica-crab"[\s\S]*?<\/svg>/u.exec(row)?.[0] ?? ''
  expect(points(svg)).toEqual(
    points(crab('agt_3c6ef362', { size: 28, scrap: true, state: 'rest' })),
  )
  expect(svg).toMatch(/^<svg[^>]*><polygon fill="var\(--paper\)"/u)
})

test('two agents show different crabs', () => {
  expect(points(itemOf('agt_3c6ef362'))).not.toEqual(points(itemOf('agt_daa66d13')))
})
