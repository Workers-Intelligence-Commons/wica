// The hub reaches only public addresses on behalf of the people who give it one, so a Connector or
// an endpoint cannot make it call its own network: a database, an admin page, a metadata service.

import { expect, test } from 'bun:test'
import { isPublic, publicOnlyFetch } from '../src/platform/public-fetch.ts'

test('private, loopback, link-local and reserved addresses are not public; others are', () => {
  const notPublic = [
    '127.0.0.1',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fe80::1',
    'fd00::1',
    'fc12:3456::1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a9fe:a9fe',
    'ff02::1',
    'not an address',
  ]
  const publicOnes = ['93.184.215.14', '172.32.0.1', '8.8.8.8', '2606:4700::1111', '::ffff:8.8.8.8']
  expect(notPublic.filter(isPublic)).toEqual([])
  expect(publicOnes.filter((a) => !isPublic(a))).toEqual([])
})

/** A network where each URL answers as `routes` says, and what reached it. */
function network(routes: Record<string, () => Response>) {
  const reached: string[] = []
  const send = (async (input: RequestInfo | URL) => {
    const url = new Request(input).url
    reached.push(url)
    const route = routes[url]
    return route ? route() : new Response('not found', { status: 404 })
  }) as typeof fetch
  return { reached, send }
}

const dns: Record<string, string[]> = {
  'mcp.example.com': ['93.184.215.14'],
  'db.internal.example': ['10.0.0.7'],
  'mixed.example.com': ['93.184.215.14', '127.0.0.1'],
}
const resolve = async (host: string) => dns[host] ?? []

test('a request to a private address, written or resolved, never leaves the hub', async () => {
  const { reached, send } = network({
    'https://mcp.example.com/': () => new Response('ok'),
  })
  const guarded = publicOnlyFetch({ fetch: send, resolve })
  const refused: string[] = []
  for (const url of [
    'https://10.0.0.5/admin',
    'https://[::1]:8443/',
    'https://localhost/',
    'https://api.localhost/',
    'https://db.internal.example:5432/',
    'https://mixed.example.com/',
    'https://nowhere.example/',
  ]) {
    await guarded(url).then(
      () => undefined,
      (error: Error) => refused.push(`${error.name} ${url}`),
    )
  }
  expect(refused).toHaveLength(7)
  expect(refused.every((line) => line.startsWith('AddressRefused '))).toBe(true)
  expect(await (await guarded('https://mcp.example.com/')).text()).toBe('ok')
  expect(reached).toEqual(['https://mcp.example.com/'])
})

test('a redirect to a private address is refused before it is followed', async () => {
  const { reached, send } = network({
    'https://mcp.example.com/start': () =>
      new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }),
    'https://mcp.example.com/moved': () =>
      new Response(null, { status: 307, headers: { location: '/here' } }),
    'https://mcp.example.com/here': () => new Response('arrived'),
  })
  const guarded = publicOnlyFetch({ fetch: send, resolve })
  await expect(guarded('https://mcp.example.com/start')).rejects.toThrow(/169\.254\.169\.254/)
  const moved = await guarded('https://mcp.example.com/moved', { method: 'POST', body: 'x' })
  expect(await moved.text()).toBe('arrived')
  expect(reached).toEqual([
    'https://mcp.example.com/start',
    'https://mcp.example.com/moved',
    'https://mcp.example.com/here',
  ])
})

test('without a resolver, written private addresses are still refused', async () => {
  const { reached, send } = network({ 'https://mcp.example.com/': () => new Response('ok') })
  const guarded = publicOnlyFetch({ fetch: send })
  await expect(guarded('https://192.168.0.10/')).rejects.toThrow(/not public/)
  expect((await guarded('https://mcp.example.com/')).status).toBe(200)
  expect(reached).toEqual(['https://mcp.example.com/'])
})
