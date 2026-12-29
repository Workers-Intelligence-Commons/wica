// A value the person gives as a secret never comes back, whatever text the server that received it
// answers (ADR 0013, 0056): neither to the agent or the program that called, nor in what Wica keeps
// or logs. The servers of these tests repeat every credential they are sent.

import { HIDDEN } from '@workers-intelligence-commons/wica-client/api'
import { afterEach, expect, spyOn, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { withoutEcho } from '../../src/secrets/echo.ts'
import { Known } from '../../src/secrets/known.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
const KEY = 'sk-given-by-the-person-42'

/** Answers every request with `status` and the credential it carried, in the words of an error. */
const repeating = (status: number) =>
  (async (input: never, init: never) => {
    const { headers } = new Request(input, init)
    const sent = headers.get('authorization') ?? headers.get('x-api-key') ?? ''
    return Response.json({ error: { message: `Incorrect API key provided: ${sent}` } }, { status })
  }) as unknown as typeof fetch

let t: Whole | undefined
afterEach(async () => {
  await t?.close()
  t = undefined
})

const CALLS = [
  ['connect_model_key', { provider: 'openai' }],
  ['connect_model_key', { provider: 'anthropic' }],
  ['add_model_server', { name: 'mine', baseUrl: 'https://models.example/v1', api: 'responses' }],
] as const

for (const status of [400, 401, 403, 404, 500])
  test(`a key a provider repeats with a status ${status} stays with the person`, async () => {
    const logged = ['log', 'warn', 'error', 'info'].map((level) =>
      spyOn(console, level as 'log').mockImplementation(() => undefined),
    )
    t = await whole({ modelFetch: repeating(status) })
    for (const [i, [service, input]] of CALLS.entries()) {
      const call = async () =>
        t!.wica.services.call(await t!.caller(t!.agent, `k${i}`), service, input)
      expect(await call()).toMatchObject({ type: 'waiting', wait: { for: 'secret' } })
      const given = await t.wica.services.give(ada, await t.caller(t.agent, `k${i}`), { key: KEY })
      const read = await call()
      // The agent learns that it did not work, in Wica's own words.
      expect(read).toMatchObject({ type: 'refused', refusal: { reason: expect.any(String) } })
      for (const said of [given instanceof Refusal ? given.reason : given, read])
        expect(JSON.stringify(said)).not.toMatch(/sk-given|Incorrect API key/u)
    }
    await t.settle()
    for (const [table, rows] of Object.entries(t.read()))
      expect([table, rows.includes(KEY)]).toEqual([table, false])
    const lines = logged.flatMap((it) => it.mock.calls.map((line) => Bun.inspect(line)))
    expect(lines.join('\n')).not.toContain(KEY)
    for (const it of logged) it.mockRestore()
  })

test('a key a provider repeats while an agent talks stays out of the conversation', async () => {
  const calls: string[] = []
  t = await whole({
    modelFetch: (async (input: never, init: never) => {
      const { url } = new Request(input, init)
      calls.push(url)
      // The key is good when Ada gives it, and refused once her agent uses it.
      return url.endsWith('/models')
        ? Response.json({ object: 'list', data: [{ id: 'gpt-mine', object: 'model' }] })
        : repeating(401)(input, init)
    }) as unknown as typeof fetch,
  })
  const server = { name: 'mine', baseUrl: 'https://models.example/v1', api: 'chat-completions' }
  const added = (await t.wica.services.byPerson(ada, 'add_model_server', {
    ...server,
    key: KEY,
  })) as { id: string }
  expect(typeof added.id).toBe('string')
  const made = (await t.wica.services.byPerson(ada, 'create_agent', {
    name: 'Reader',
    model: `${added.id}/gpt-mine`,
  })) as { id: string }
  await t.wica.services.byPerson(ada, 'send_to_conversation', { conversation: made.id, text: 'Hi' })
  await t.settle()
  expect(calls.some((url) => url.endsWith('/chat/completions'))).toBe(true)
  const { items } = (await t.wica.services.byPerson(ada, 'read_messages', {
    conversation: made.id,
  })) as { items: { kind: string; text?: string }[] }
  expect(items.find(({ kind }) => kind === 'failure')).toBeDefined()
  for (const [table, rows] of Object.entries(t.read()))
    expect([table, rows.includes(KEY)]).toEqual([table, false])
})

test('what a server answers loses the credential it was sent, however its text is cut', async () => {
  const text = `before ${KEY} between ${KEY.slice(0, 9)} and ${KEY}${KEY} after ${KEY.slice(0, 5)}`
  const bytes = new TextEncoder().encode(text)
  for (let size = 1; size <= bytes.length; size += 3) {
    const cut = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < bytes.length; at += size)
          controller.enqueue(bytes.slice(at, at + size))
        controller.close()
      },
    })
    const send = withoutEcho((async () => new Response(cut, { status: 401 })) as never)
    const answer = await send('https://models.example/', {
      headers: { authorization: `Bearer ${KEY}` },
    })
    expect(answer.status).toBe(401)
    expect(await answer.text()).toBe(text.replaceAll(KEY, HIDDEN))
  }
})

const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))
const b64url = (text: string) =>
  b64(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const AWKWARD = 'clé/+ "secrète"?&>>>~~~'

test('what a server answers loses the credential in the usual encodings too', async () => {
  for (const key of [KEY, AWKWARD]) {
    const forms: readonly string[] = [
      key,
      encodeURIComponent(key),
      new URLSearchParams({ key }).toString().slice('key='.length),
      JSON.stringify(key).slice(1, -1),
      ...['', 'u:', 'me:', 'user:'].flatMap((before) =>
        ['', '!', '\n'].flatMap((after) => [
          b64(before + key + after),
          b64url(before + key + after),
        ]),
      ),
    ]
    // Longer than what surrounds the key in an encoding may stay, and tells nothing of it.
    const told = (text: string) =>
      forms.filter((form) => text.includes(form.slice(4, -6)) && form.length > 20)
    for (const form of forms) {
      const said = Known.of([key]).value({ [form]: `said ${form}.` })
      expect([form, told(JSON.stringify(said))]).toEqual([form, []])
      const send = withoutEcho((async () => new Response(`said ${form}.`)) as never)
      const answer = await send('https://models.example/', {
        headers: { 'x-auth': b64url(key), authorization: `Basic ${b64(`me:${key}`)}` },
      })
      expect([form, told(await answer.text())]).toEqual([form, []])
    }
  }
})

test('a credential is known by every header that carries one', async () => {
  for (const [name, value] of [
    ['authorization', `Bearer ${KEY}`],
    ['authorization', `Basic ${b64(`me:${KEY}`)}`],
    ['proxy-authorization', KEY],
    ['x-api-key', KEY],
    ['x-auth', KEY],
    ['x-goog-api-key', KEY],
    ['x-access-token', KEY],
    ['x-password', KEY],
    ['cookie', `theme=dark; session=${KEY}; other=1`],
  ] as const) {
    const send = withoutEcho(
      (async () =>
        new Response(`You sent ${KEY}`, {
          headers: { 'www-authenticate': `Bearer error="${KEY}"`, 'x-request-id': 'r1' },
        })) as never,
    )
    const answer = await send('https://models.example/', { headers: { [name]: value } })
    expect([name, await answer.text()]).toEqual([name, `You sent ${HIDDEN}`])
    expect(answer.headers.get('www-authenticate')).toBe(`Bearer error="${HIDDEN}"`)
    expect(answer.headers.get('x-request-id')).toBe('r1')
  }
})

test('what is no credential stays as the server said it', async () => {
  const send = withoutEcho((async () => new Response('application/json, theme dark')) as never)
  const answer = await send('https://models.example/', {
    headers: { accept: 'application/json', cookie: 'theme=dark', 'x-auth': 'short' },
  })
  expect(await answer.text()).toBe('application/json, theme dark')
})

test('an event is not held back while its stream stays open', async () => {
  const open = new TransformStream<Uint8Array, Uint8Array>()
  const send = withoutEcho((async () => new Response(open.readable)) as never)
  const answer = await send('https://models.example/', { headers: { 'x-api-key': KEY } })
  const reader = answer.body!.getReader()
  void open.writable.getWriter().write(new TextEncoder().encode('data: hello\n\n'))
  expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: hello\n\n')
  await reader.cancel()
})

test('an error that repeats the credential loses it, in what caused it too, and still says what went wrong', async () => {
  const key = 'sk-of-ada-0123456789'
  const thrown = (make: () => unknown) =>
    withoutEcho((async () => {
      throw make()
    }) as never)('https://api.example/v1', { headers: { authorization: `Bearer ${key}` } }).then(
      () => null,
      (error: unknown) => error as Error & { code?: string; cause?: { code?: string } },
    )
  const repeats = await thrown(() =>
    Object.assign(new TypeError(`Header 'Bearer ${key}' is wrong`), {
      code: 'ERR',
      sent: { authorization: [`Bearer ${key}`] },
      request: new Request('https://api.example/v1', { headers: { authorization: key } }),
      cause: Object.assign(new Error(`refused ${encodeURIComponent(key)}`), {
        code: 'ECONNREFUSED',
      }),
    }),
  )
  expect(Bun.inspect(repeats, { depth: 20 })).not.toContain(key)
  expect(repeats?.stack).not.toContain(key)
  expect(repeats).toBeInstanceOf(TypeError)
  expect(repeats?.code).toBe('ERR')
  expect(repeats?.cause?.code).toBe('ECONNREFUSED')
  const aborted = new DOMException('The operation was aborted.', 'AbortError')
  expect(await thrown(() => aborted)).toBe(aborted as never)
  expect((await thrown(() => new DOMException(`no ${key}`, 'AbortError')))?.name).toBe('AbortError')
})
