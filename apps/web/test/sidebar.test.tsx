// The sidebar as the web build draws it: React Native for Web stands in for React Native, as
// Expo's web export does.

import { plugin } from 'bun'
import { expect, test } from 'bun:test'
import { crab } from '@workers-intelligence-commons/wica-crab'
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

/** The points of every polygon of an SVG text, in order. */
const points = (svg: string) => [...svg.matchAll(/points="([^"]+)"/gu)].map((m) => m[1])

/** The page an agent of the list renders to, named Rosa whatever its id. */
const itemOf = (id: string) =>
  renderToStaticMarkup(
    <WicamaradeRow agent={{ id, name: 'Rosa', stopped: false }} current={false} depth={0} />,
  )

test('an agent of the list shows its own crab before its name, hidden from screen readers', () => {
  const html = itemOf('agt_3c6ef362')
  const svg = /<svg[^>]*class="wica-crab"[\s\S]*?<\/svg>/u.exec(html)?.[0] ?? ''
  expect(points(svg)).toEqual(points(crab('agt_3c6ef362', { size: 28 })))
  expect(svg).toContain('aria-hidden="true"')
  expect(html.indexOf('wica-crab')).toBeLessThan(html.indexOf('>Rosa<'))
})

test('the current row draws its crab on its own scrap, so its ochre stays seen on the ochre strip', () => {
  const html = renderToStaticMarkup(
    <WicamaradeRow
      agent={{ id: 'agt_3c6ef362', name: 'Rosa', stopped: false }}
      current
      depth={0}
    />,
  )
  const svg = /<svg[^>]*class="wica-crab"[\s\S]*?<\/svg>/u.exec(html)?.[0] ?? ''
  expect(points(svg)).toEqual(
    points(crab('agt_3c6ef362', { size: 28, scrap: true, state: 'rest' })),
  )
  expect(svg).toMatch(/^<svg[^>]*><polygon fill="var\(--paper\)"/u)
})

test('two agents show different crabs', () => {
  expect(points(itemOf('agt_3c6ef362'))).not.toEqual(points(itemOf('agt_daa66d13')))
})
