// How long Wica's server on Node waits for a request: as long as it advances. Run by Node, whose
// HTTP server Bun does not have.

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { connect, type Socket } from 'node:net'
import { fileURLToPath } from 'node:url'

const SILENCE_MS = 400

let child: Bun.Subprocess<'pipe', 'pipe', 'inherit'>
let port = 0

beforeAll(async () => {
  const host = fileURLToPath(new URL('./serve-host.ts', import.meta.url))
  child = Bun.spawn(['node', host, String(SILENCE_MS)], {
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
  })
  const { value } = await child.stdout.getReader().read()
  port = Number(new TextDecoder().decode(value))
})

afterAll(async () => {
  child.kill()
  await child.exited
})

/** Sends a body of `size` bytes as `send` writes it, and gives what came back and when. */
async function upload(path: string, size: number, send: (socket: Socket) => Promise<void>) {
  const start = performance.now()
  const socket = connect(port, '127.0.0.1')
  let answer = ''
  const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()))
  const answered = new Promise<void>((resolve) =>
    socket.on('data', (data) => {
      answer += String(data)
      resolve()
    }),
  )
  socket.on('error', () => undefined)
  socket.write(`POST ${path} HTTP/1.1\r\nhost: wica\r\ncontent-length: ${size}\r\n\r\n`)
  void send(socket)
  await Promise.race([answered, closed])
  const ms = performance.now() - start
  socket.destroy()
  return { status: Number(answer.split(' ')[1]), body: answer.split('\r\n\r\n')[1], ms }
}

const every = (ms: number, bytes: number, times: number) => async (socket: Socket) => {
  for (let sent = 0; sent < times && !socket.destroyed; sent++) {
    socket.write(new Uint8Array(bytes))
    await Bun.sleep(ms)
  }
}

test('a long upload that advances is received whole', async () => {
  const sent = await upload('/', 1_600_000, every(100, 100_000, 16))
  expect([sent.status, sent.body]).toEqual([200, '1600000'])
  expect(sent.ms).toBeGreaterThan(SILENCE_MS * 3)
})

test('a sender that stops, or that sends almost nothing, is cut', async () => {
  for (const send of [every(0, 100_000, 1), every(50, 1, 200)]) {
    const sent = await upload('/', 1_600_000, send)
    expect(sent.status).toBe(408)
    expect(sent.ms).toBeLessThan(SILENCE_MS * 4)
  }
})

test('a sender whom Wica keeps waiting is not cut', async () => {
  const sent = await upload('/late', 8_000_000, every(0, 8_000_000, 1))
  expect([sent.status, sent.body]).toEqual([200, '8000000'])
})

test('a request whose headers do not end is cut', async () => {
  const socket = connect(port, '127.0.0.1')
  const closed = new Promise<string>((resolve) => socket.once('close', () => resolve('cut')))
  socket.on('error', () => undefined)
  socket.resume()
  socket.write('POST / HTTP/1.1\r\nhost: wica\r\n')
  expect(await Promise.race([closed, Bun.sleep(SILENCE_MS * 5).then(() => 'open')])).toBe('cut')
})
