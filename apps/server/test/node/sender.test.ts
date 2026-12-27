// Whose address a request counts under: one the request could write itself is never believed.

import { expect, test } from 'bun:test'
import { senders } from '../../src/node/sender.ts'

const at = (options: { onFly?: boolean; proxies?: readonly string[] } = {}) =>
  senders({
    onFly: options.onFly ?? false,
    proxies: async () => {
      if (options.proxies === undefined) throw new Error('no such name')
      return options.proxies
    },
    now: () => 0,
  })
const said = new Headers({
  'x-wica-client-address': '203.0.113.7',
  'fly-client-ip': '203.0.113.8',
  'x-forwarded-for': '203.0.113.9',
})

test('behind the proxy of the Compose file, it is the one that proxy wrote', async () => {
  expect(await at({ proxies: ['172.20.0.4'] })(said, '::ffff:172.20.0.4')).toBe('203.0.113.7')
})

test('from anywhere else, what a header says is ignored', async () => {
  const compose = at({ proxies: ['172.20.0.4'] })
  // Another container, or a port of Wica published beside the proxy.
  expect(await compose(said, '172.20.0.1')).toBeUndefined()
  expect(await compose(said, '198.51.100.2')).toBe('198.51.100.2')
  expect(await at()(said, '198.51.100.2')).toBe('198.51.100.2')
  expect(await at()(said, '2001:db8::1')).toBe('2001:db8::1')
})

test('behind a proxy it does not know, Wica tells nobody apart', async () => {
  for (const peer of ['127.0.0.1', '10.0.0.3', '::1', 'fd00::2', undefined])
    expect(await at()(said, peer)).toBeUndefined()
})

test('on Fly.io, it is the one its proxy wrote', async () => {
  expect(await at({ onFly: true })(said, '172.16.3.2')).toBe('203.0.113.8')
  expect(await at({ onFly: true })(new Headers(), '172.16.3.2')).toBeUndefined()
})
