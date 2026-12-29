// What a page of a Wica may load from where it stands (ADR 0092). The built application tries the
// same with real requests in `e2e/hostile.ts`; these are the networks that one computer lacks.

import { expect, test } from 'bun:test'
import { goesTo, linkedAddress, mayReach } from '../src/main/addresses.ts'

const names: Readonly<Record<string, readonly string[]>> = {
  'wica.example': ['203.0.113.7'],
  'wica.home': ['192.168.1.4'],
  'pictures.example': ['198.51.100.2', '2001:db8::2'],
  'router.home': ['192.168.1.1'],
  'to-this.example': ['127.0.0.1'],
  'mixed.example': ['198.51.100.2', '10.0.0.8'],
  'my-lan-address.example': ['192.168.1.20'],
  'six.example': ['::1'],
}
const network = {
  addressesOf: async (host: string) => names[host] ?? [],
  own: () => ['127.0.0.1', '::1', '192.168.1.20', 'fd00::20'],
}
const reaches = (page: string, url: string) => mayReach({ page, server: page }, url, network)

test('no Wica but the one on this computer reaches a program of this computer', async () => {
  for (const page of ['https://wica.example', 'http://wica.home', 'http://127.0.0.1:4000'])
    for (const host of [
      'localhost',
      'x.localhost.',
      '127.9.9.9',
      '[::1]',
      '[::ffff:7f00:1]',
      '0.0.0.0',
      '[::]',
      '192.168.1.20',
      '[fd00::20]',
      'to-this.example',
      'my-lan-address.example',
      'six.example',
    ])
      expect(`${host} ${await reaches(page, `http://${host}:9/x`)}`).toBe(`${host} false`)
  expect(await reaches('http://127.0.0.1:4000', 'ws://127.0.0.1:4000/x')).toBe(true)
})

test('a Wica on the web does not reach the network of the person, and one on that network does', async () => {
  for (const host of ['router.home', '10.1.2.3', '[fe80::1]', '169.254.169.254', 'mixed.example']) {
    expect(await reaches('https://wica.example', `http://${host}/`)).toBe(false)
    expect(await reaches('http://wica.home', `http://${host}/`)).toBe(true)
  }
  for (const page of ['https://wica.example', 'http://wica.home', 'http://127.0.0.1:4000'])
    expect(await reaches(page, 'https://pictures.example/a.png')).toBe(true)
})

test('a link leaves Wica for the browser, and a page that signs in goes on where it is', () => {
  const at = { page: 'https://wica.example/space', server: 'https://api.wica.example' }
  const go = (from: string, to: string) => goesTo(at, { from, to })
  expect(go('https://wica.example/space', 'https://wica.example/space/x')).toBe('here')
  expect(go('https://wica.example/space', 'https://api.wica.example/auth')).toBe('here')
  expect(go('https://wica.example/space', 'https://elsewhere.example')).toBe('browser')
  expect(go('https://sign-in.example/a', 'https://sign-in.example/b')).toBe('here')
  expect(go('https://wica.example/space', 'https://wica.example.evil.example')).toBe('browser')
  for (const to of ['file:///etc/passwd', 'javascript:1', 'wica-application://pages', 'smb://a/b'])
    expect(go('https://wica.example/space', to)).toBe('nowhere')
})

const link = (url: string) => linkedAddress(`wica://open?url=${encodeURIComponent(url)}`)
test('a link of Wica carries an address of the web and nothing else', () => {
  expect(link('https://wica.example/invite/x?a=b#c')).toBe('https://wica.example/invite/x?a=b#c')
  for (const it of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'wica-application://pages',
    '',
    'x',
  ])
    expect(link(it)).toBeNull()
  expect(linkedAddress('https://wica.example')).toBeNull()
})
