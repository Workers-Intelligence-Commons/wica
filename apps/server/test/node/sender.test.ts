// Whose address a request counts under: one the request could write itself is never believed.

import { expect, test } from 'bun:test'
import type { ProxySetting } from '@workers-intelligence-commons/wica-core/platform/settings'
import { senders } from '../../src/node/sender.ts'

type Options = { onFly?: boolean; proxies?: readonly string[]; proxy?: ProxySetting }
const seen = (options: Options = {}) =>
  senders({
    onFly: options.onFly ?? false,
    proxies: async () => {
      if (options.proxies === undefined) throw new Error('no such name')
      return options.proxies
    },
    proxy: () => options.proxy ?? null,
    now: () => 0,
  })
const at =
  (options: Options = {}) =>
  async (headers: Headers, peer: string | undefined) =>
    (await seen(options)(headers, peer)).address ?? undefined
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

const compose = { proxies: ['172.20.0.4'] }
const throughCaddy = (address: string, more: Record<string, string> = {}) =>
  new Headers({ 'x-wica-client-address': address, ...more })

test('an address that every visitor shares, such as the gateway of Docker, tells nobody apart', async () => {
  for (const shared of ['172.20.0.1', '10.0.2.2', '127.0.0.1', '::ffff:172.20.0.1', 'fd00::1', ''])
    expect(await seen(compose)(throughCaddy(shared), '172.20.0.4')).toEqual({
      address: null,
      through: shared.replace('::ffff:', '') || null,
    })
})

const proxy = { header: 'x-forwarded-for', count: 1, from: [] }

test('behind the proxy an administrator set, it is the one that proxy wrote last', async () => {
  // A visitor may begin the header with what they like: only its end is the proxy's.
  const written = '192.0.2.66, 198.51.100.4'
  const set = seen({ ...compose, proxy })
  const forwarded = throughCaddy('172.20.0.1', {
    'x-wica-forwarded-for': written,
    // Caddy writes this one for itself.
    'x-forwarded-for': '172.20.0.1',
  })
  expect(await set(forwarded, '172.20.0.4')).toEqual({
    address: '198.51.100.4',
    through: '172.20.0.1',
  })
  const direct = seen({ proxy })
  expect((await direct(new Headers({ 'x-forwarded-for': written }), '10.0.0.3')).address).toBe(
    '198.51.100.4',
  )
  const two = seen({ proxy: { ...proxy, count: 2 } })
  expect((await two(new Headers({ 'x-forwarded-for': written }), '10.0.0.3')).address).toBe(
    '192.0.2.66',
  )
})

test('a proxy that writes nothing Wica can read tells nobody apart', async () => {
  const set = seen({ proxy: { ...proxy, count: 2 } })
  for (const value of [undefined, '', 'unknown', '198.51.100.4', 'x, 198.51.100.4']) {
    const headers = new Headers(value === undefined ? {} : { 'x-forwarded-for': value })
    expect((await set(headers, '10.0.0.3')).address).toBeNull()
  }
})

test('an address with its port, or in brackets, is read', async () => {
  const set = seen({ proxy })
  for (const [value, address] of [
    ['198.51.100.4:4711', '198.51.100.4'],
    ['[2001:db8::1]:443', '2001:db8::1'],
    ['[2001:db8::1]', '2001:db8::1'],
    // People of the network of a company, whom their own proxy tells apart.
    ['10.1.2.3', '10.1.2.3'],
  ] as const)
    expect((await set(new Headers({ 'x-forwarded-for': value }), '10.0.0.3')).address).toBe(address)
})

test('who comes from the internet without the proxy cannot say who they are', async () => {
  const forged = new Headers({ 'x-forwarded-for': '192.0.2.66', 'cf-connecting-ip': '192.0.2.66' })
  expect((await seen({ proxy })(forged, '203.0.113.5')).address).toBe('203.0.113.5')
  // A proxy that stands on the internet is believed by its own address.
  const outside = seen({
    proxy: { header: 'cf-connecting-ip', count: 1, from: ['203.0.112.0/22'] },
  })
  expect((await outside(forged, '203.0.113.5')).address).toBe('192.0.2.66')
  expect((await outside(forged, '198.51.100.9')).address).toBe('198.51.100.9')
})
