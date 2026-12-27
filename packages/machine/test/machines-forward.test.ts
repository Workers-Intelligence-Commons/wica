// A real machine forwarding HTTP requests for Wica (ADR 0047) to servers on this computer, over
// the binary protocol (ADR 0046): through `machineFetch`, the one port Wica sends them by, a real
// server and a real machine connected over a real WebSocket. The machine's settings name the
// destinations; nobody answers its questions here, so an undecided one is refused (ADR 0048).

import { afterEach, expect, test } from 'bun:test'
import { gzipSync } from 'node:zlib'
import { type ConnectionEvent, openWebSocket, startMachine } from '../src/index.ts'
import { webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { type Fetch, MachineFetchError, machineFetch } from '../../core/src/machines/forwarding.ts'
import { startWica, type TestWica } from '../../core/test/fixtures/wica-for-machines.ts'
import { makeMachine, pairMachine, runMachine, type TestMachine } from './fixtures/machines.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

const nothing = () => {}

/** What the service saw of each request. */
type Seen = { method: string; path: string; headers: Record<string, string>; body: string }

/**
 * A service on 127.0.0.1: `/echo` answers what it received, `/events` sends one event at once
 * and the next once `release` is called, `/gzip` answers a gzip body, `/away` redirects to
 * `elsewhere`, `/cookies` sets two cookies.
 */
function service(elsewhere = '') {
  const seen: Seen[] = []
  let release: () => void = nothing
  let aborted = 0
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const body = await request.text()
      seen.push({
        method: request.method,
        path: url.pathname,
        headers: Object.fromEntries(request.headers),
        body,
      })
      request.signal.addEventListener('abort', () => aborted++)
      switch (url.pathname) {
        case '/echo':
          return new Response(`${request.method} ${body}`, { headers: { 'x-echo': 'yes' } })
        case '/events': {
          const encoder = new TextEncoder()
          return new Response(
            new ReadableStream({
              async start(controller) {
                controller.enqueue(encoder.encode('data: one\n\n'))
                await new Promise<void>((resolve) => {
                  release = resolve
                })
                controller.enqueue(encoder.encode('data: two\n\n'))
                controller.close()
              },
            }),
            { headers: { 'content-type': 'text/event-stream' } },
          )
        }
        case '/gzip':
          return new Response(gzipSync('compressed on the way'), {
            headers: { 'content-encoding': 'gzip', 'content-type': 'text/plain' },
          })
        case '/away':
          return Response.redirect(elsewhere, 302)
        case '/cookies': {
          const headers = new Headers()
          headers.append('set-cookie', 'a=1')
          headers.append('set-cookie', 'b=2')
          return new Response('ok', { headers })
        }
        default:
          return new Response('not here', { status: 404 })
      }
    },
  })
  cleanups.push(async () => server.stop(true))
  return {
    url: `http://127.0.0.1:${server.port}`,
    port: server.port,
    seen,
    release: () => release(),
    aborted: () => aborted,
  }
}

/**
 * The requests here carry no secret, so the machine's person is never asked whether they may manage
 * one (ADR 0054): an authorization that refuses everything shows it.
 */
const noSecretCarried = { may: async () => ({ ok: true, value: false }) as const }

/** Wica, and a machine paired with it whose settings allow `allowed` and deny `denied`. */
async function setUp(allowed: string[], denied: string[] = []) {
  const wica = await startWica({ suites: webSuites })
  const machine = await makeMachine(() => ({ destinations: { allow: allowed, deny: denied } }))
  cleanups.push(wica.stop, machine.remove)
  const { machineId } = await pairMachine(wica, machine, webSuites)
  const run = await runMachine(machine, webSuites)
  cleanups.push(run.running.stop)
  const fetchThrough: Fetch = machineFetch(
    { calls: wica.access.calls, links: wica.links, authorization: noSecretCarried },
    { owner: 'ada' },
    machineId,
  )
  return { wica, machine, machineId, fetch: fetchThrough, run }
}

/** The failure a request through the machine was refused with. */
async function failureOf(request: Promise<Response>) {
  const error = await request.then(
    () => null,
    (e: unknown) => e,
  )
  if (!(error instanceof MachineFetchError)) throw new Error(`no MachineFetchError: ${error}`)
  return error.failure
}

test('a request goes out from the machine as Wica wrote it, and its response comes back', async () => {
  const target = service()
  const { fetch } = await setUp([target.url])
  const response = await fetch(`${target.url}/echo`, {
    method: 'POST',
    headers: {
      'content-type': 'text/plain',
      'x-custom': 'kept',
      // Headers of one hop only, which the machine does not pass on.
      'proxy-authorization': 'Basic secret',
      te: 'trailers',
    },
    body: 'hello',
  })
  expect(response.status).toBe(200)
  expect(response.headers.get('x-echo')).toBe('yes')
  expect(await response.text()).toBe('POST hello')
  const [seen] = target.seen
  expect(seen?.headers['x-custom']).toBe('kept')
  expect(seen?.headers['content-type']).toBe('text/plain')
  expect(seen?.headers['proxy-authorization']).toBeUndefined()
  expect(seen?.headers.te).toBeUndefined()
  expect(seen?.headers.host).toBe(`127.0.0.1:${target.port}`)
})

test('repeated response headers stay apart', async () => {
  const target = service()
  const { fetch } = await setUp([target.url])
  const response = await fetch(`${target.url}/cookies`)
  expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
})

test('a compressed body comes back compressed, as the service sent it', async () => {
  const target = service()
  const { fetch } = await setUp([target.url])
  const response = await fetch(`${target.url}/gzip`)
  expect(response.headers.get('content-encoding')).toBe('gzip')
  const bytes = new Uint8Array(await response.arrayBuffer())
  expect(Bun.gunzipSync(bytes)).toEqual(new TextEncoder().encode('compressed on the way'))
})

test('server-sent events stream through the machine as the service sends them', async () => {
  const target = service()
  const { fetch } = await setUp([target.url])
  const response = await fetch(`${target.url}/events`)
  expect(response.headers.get('content-type')).toBe('text/event-stream')
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  // The first event arrives while the service still holds the second.
  expect(decoder.decode((await reader.read()).value)).toBe('data: one\n\n')
  target.release()
  let rest = ''
  for (let read = await reader.read(); !read.done; read = await reader.read())
    rest += decoder.decode(read.value)
  expect(rest).toBe('data: two\n\n')
})

test('aborting a request stops it at the service', async () => {
  const target = service()
  const { fetch } = await setUp([target.url])
  const controller = new AbortController()
  const response = await fetch(`${target.url}/events`, { signal: controller.signal })
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  await reader.read()
  controller.abort()
  const until = Date.now() + 5000
  while (target.aborted() === 0 && Date.now() < until) await Bun.sleep(20)
  expect(target.aborted()).toBe(1)
})

test('a destination the settings do not allow is refused, and the request never leaves', async () => {
  const allowed = service()
  const other = service()
  const { fetch } = await setUp([allowed.url])
  expect(await failureOf(fetch(`${other.url}/echo`))).toEqual({
    _tag: 'Refused',
    reason: 'DestinationNotAllowed',
    message: expect.any(String),
  })
  expect(other.seen).toEqual([])
})

test('a deny rule wins over the allow rule that also holds the destination', async () => {
  const target = service()
  const { fetch } = await setUp(['127.0.0.1'], [`127.0.0.1:${target.port}`])
  expect((await failureOf(fetch(`${target.url}/echo`))) as unknown).toMatchObject({
    _tag: 'Refused',
    reason: 'DestinationNotAllowed',
  })
  expect(target.seen).toEqual([])
})

test('a redirect to a destination the settings do not allow is refused at that hop', async () => {
  const other = service()
  const target = service(`${other.url}/echo`)
  const { fetch } = await setUp([target.url])
  expect((await failureOf(fetch(`${target.url}/away`))) as unknown).toMatchObject({
    _tag: 'Refused',
    reason: 'DestinationNotAllowed',
  })
  expect(target.seen.map((s) => s.path)).toEqual(['/away'])
  expect(other.seen).toEqual([])
  // Handed back instead, the redirect is Wica's to follow or not.
  const manual = await fetch(`${target.url}/away`, { redirect: 'manual' })
  expect(manual.status).toBe(302)
  expect(manual.headers.get('location')).toBe(`${other.url}/echo`)
})

test('a redirect to another origin drops the credentials the request carried for the first', async () => {
  const other = service()
  const target = service(`${other.url}/echo`)
  const { fetch } = await setUp([target.url, other.url])
  const credentials = {
    authorization: 'Bearer secret',
    cookie: 'session=secret',
    'x-api-key': 'secret',
    'x-goog-api-key': 'secret',
    'api-key': 'secret',
  }
  const away = await fetch(`${target.url}/away`, {
    headers: { ...credentials, 'x-custom': 'kept' },
  })
  expect(await away.text()).toBe('GET ')
  expect(target.seen[0]?.headers).toMatchObject(credentials)
  const [arrived] = other.seen
  expect(arrived?.headers['x-custom']).toBe('kept')
  for (const name of Object.keys(credentials)) expect(arrived?.headers[name]).toBeUndefined()
})

test('a link-local address is refused even when the settings allow it', async () => {
  const { fetch } = await setUp(['169.254.0.0/16'])
  expect(
    (await failureOf(fetch('http://169.254.169.254/latest/meta-data/'))) as unknown,
  ).toMatchObject({
    _tag: 'Refused',
    reason: 'DestinationNotAllowed',
  })
})

test('a request through a machine that is offline fails as other calls do', async () => {
  const target = service()
  const { wica, machineId, fetch, run } = await setUp([target.url])
  await run.running.stop()
  const until = Date.now() + 5000
  while (Date.now() < until) {
    const online = await wica.links.online(machineId)
    if (online.ok && !online.value) break
    await Bun.sleep(10)
  }
  expect(await failureOf(fetch(`${target.url}/echo`))).toEqual({ _tag: 'MachineOffline' })
})

/** Starts `machine` with a socket that offers `protocols` instead of its own versions. */
async function offering(machine: TestMachine, protocols: string[]) {
  const events: ConnectionEvent[] = []
  const started = await startMachine({
    env: machine.env,
    home: machine.home,
    suites: webSuites,
    keychain: null,
    openSocket: (url, _protocols, socketEvents) => openWebSocket(url, protocols, socketEvents),
    onEvent: (event) => events.push(event),
  })
  if (!started.ok) throw new Error(`the machine did not start: ${started.failure._tag}`)
  cleanups.push(started.value.stop)
  const until = Date.now() + 5000
  while (!events.some((e) => e.type === 'refused') && Date.now() < until) await Bun.sleep(10)
  return events.filter((e) => e.type === 'refused')
}

test('without a protocol version both speak, Wica refuses the machine and names who must update', async () => {
  const wica: TestWica = await startWica({ suites: webSuites })
  const machine = await makeMachine(() => ({}))
  cleanups.push(wica.stop, machine.remove)
  await pairMachine(wica, machine, webSuites)
  // A machine from before the binary protocol.
  expect(await offering(machine, ['wica-machine.2'])).toEqual([
    { type: 'refused', reason: 'update-machine' },
  ])
  // A machine newer than this Wica.
  expect(await offering(machine, ['wica-machine.9'])).toEqual([
    { type: 'refused', reason: 'update-wica' },
  ])
})

test('who may forward through a machine is decided as for its other actions', async () => {
  const target = service()
  const { wica, machineId } = await setUp([target.url])
  const deps = {
    calls: wica.access.calls,
    links: wica.links,
    authorization: noSecretCarried,
  }
  // Another person does not see the machine, nor does a conversation the authorization refuses.
  const someoneElse = machineFetch(deps, { owner: 'bob' }, machineId)
  const refusedUse = machineFetch(
    deps,
    { owner: 'ada', mayUse: async () => ({ ok: true, value: false }) },
    machineId,
  )
  for (const fetch of [someoneElse, refusedUse])
    expect(await failureOf(fetch(`${target.url}/echo`))).toEqual({
      _tag: 'UnknownMachine',
      machine: machineId,
    })
  expect(target.seen).toEqual([])
})

test('a request goes through the machine of the identifier it was given, never one of that name', async () => {
  const target = service()
  const { wica } = await setUp([target.url])
  // What a model server keeps is an identifier: the person's own machine named so is another one.
  const byName = machineFetch(
    { calls: wica.access.calls, links: wica.links, authorization: noSecretCarried },
    { owner: 'ada' },
    'laptop',
  )
  expect(await failureOf(byName(`${target.url}/echo`))).toEqual({
    _tag: 'UnknownMachine',
    machine: 'laptop',
  })
  expect(target.seen).toEqual([])
})
