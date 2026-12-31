import { describe, expect, test } from 'bun:test'
import { fromUtf8, randomBytes, utf8 } from '../../src/protocol/bytes.ts'
import { sealedChannel } from '../../src/protocol/channel.ts'
import type { Frame } from '../../src/protocol/frames.ts'
import { type ProcessTask, startedTaskId } from '../../src/protocol/tools.ts'
import { HEARTBEAT_LOST, Wire } from '../../src/protocol/wire.ts'

async function pair() {
  const secret = randomBytes(64)
  const transcript = utf8('transcript')
  return {
    wica: await sealedChannel(secret, transcript, 'server'),
    machine: await sealedChannel(secret, transcript, 'machine'),
  }
}

const opened = async (bytes: Promise<Uint8Array | null>) => {
  const value = await bytes
  return value === null ? null : fromUtf8(value)
}

test('a sealed frame opens once, in order, on the other side only', async () => {
  const { wica, machine } = await pair()
  const first = await wica.seal(utf8('one'))
  const second = await wica.seal(utf8('two'))
  expect(await opened(machine.open(second))).toBeNull()
  expect(await opened(machine.open(first))).toBe('one')
  expect(await opened(machine.open(first))).toBeNull()
  expect(await opened(machine.open(second))).toBe('two')
  // A frame comes back to its sender: the directions have different keys.
  expect(await wica.open(await wica.seal(utf8('three')))).toBeNull()
})

test('a frame changed on the way does not open', async () => {
  const { wica, machine } = await pair()
  const sealed = await wica.seal(utf8('frame'))
  const flipped = sealed.slice()
  flipped[0] = (flipped[0] ?? 0) ^ 1
  expect(await machine.open(flipped)).toBeNull()
  expect(await machine.open(sealed.slice(0, 5))).toBeNull()
})

test('a side that stops answering is found by the heartbeat and closed', async () => {
  let delivering = true
  const closed: number[] = []
  const frames: Frame[] = []
  const a: Wire = new Wire(
    { send: (bytes) => delivering && queueMicrotask(() => b.receive(bytes)), close: () => {} },
    { frame: (f) => frames.push(f), closed: (code) => closed.push(code) },
    { agreed: 3 },
  )
  const b: Wire = new Wire(
    { send: (bytes) => delivering && queueMicrotask(() => a.receive(bytes)), close: () => {} },
    { frame: (f) => frames.push(f), closed: () => {} },
    { agreed: 3 },
  )
  a.startHeartbeat(20)
  b.startHeartbeat(20)
  await Bun.sleep(150)
  // Pings and pongs kept both sides alive, and never reached the frame handlers.
  expect(closed).toEqual([])
  expect(frames).toEqual([])
  // The link dies without closing: nothing arrives anymore.
  delivering = false
  await Bun.sleep(150)
  expect(closed).toEqual([HEARTBEAT_LOST])
  b.close()
})

const text = (value: string) => ({ content: [{ type: 'text', text: value }] })

describe('the answer of start_process', () => {
  test('gives Wica its task identifier, and nothing for a failure or another text', () => {
    const task: ProcessTask = {
      taskId: 't1',
      command: 'make',
      cwd: '/work',
      status: 'working',
      exitCode: null,
    }
    expect(startedTaskId(text(JSON.stringify(task, null, 2)))).toBe('t1')
    expect(startedTaskId({ ...text(JSON.stringify(task)), isError: true })).toBeNull()
    expect(startedTaskId(text('not json'))).toBeNull()
    expect(startedTaskId({ content: [] })).toBeNull()
  })
})
