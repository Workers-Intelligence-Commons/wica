// The binary format of the machine protocol (ADR 0046): every frame and every forwarding message
// comes back from its bytes as it was written, in the version it was written in, and bytes that
// hold no whole frame are refused rather than misread. The frames are generated from a seed, so a
// failure can be replayed.

import { describe, expect, test } from 'bun:test'
import type { ForwardMessage } from '../../src/protocol/forwarding.ts'
import {
  chooseVersion,
  decodeForwardMessage,
  decodeFrame,
  encodeForwardMessage,
  encodeFrame,
  type Frame,
  offeredVersions,
  PROTOCOL_VERSIONS,
  subprotocol,
} from '../../src/protocol/frames.ts'

/** A small seeded generator (mulberry32), so each run makes the same frames. */
function generator(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (max: number) => Math.floor(next() * max)
  const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T
  // Empty, ASCII, accents, emoji and a NUL: what a text can hold.
  const text = () =>
    Array.from({ length: pick([0, 1, 5, 40, 300]) }, () =>
      pick(['a', 'Z', ' ', 'é', '漢', '😀', '\u0000', '\n', '"']),
    ).join('')
  const bytes = () => Uint8Array.from({ length: pick([0, 1, 16, 1000, 70_000]) }, () => int(256))
  // Edges of the integer encoding, as well as ordinary values.
  const uint = () =>
    pick([
      0,
      1,
      127,
      128,
      255,
      16_383,
      16_384,
      2 ** 31,
      2 ** 32 + 5,
      Number.MAX_SAFE_INTEGER,
      int(1e6),
    ])
  const list = <T>(item: () => T) => Array.from({ length: pick([0, 1, 3]) }, item)
  const headers = () => list(() => [text(), text()] as const)
  return { int, pick, text, bytes, uint, list, headers, bool: () => next() < 0.5 }
}

type Gen = ReturnType<typeof generator>

function forwardMessage(g: Gen): ForwardMessage {
  const id = g.uint()
  switch (g.int(9)) {
    case 0:
      return {
        k: 'request',
        id,
        head: {
          method: g.text(),
          url: g.text(),
          headers: g.headers(),
          redirect: g.pick(['follow', 'manual', 'error'] as const),
        },
        body: g.bool(),
        window: g.uint(),
      }
    case 1:
      return { k: 'body', id, chunk: g.bytes() }
    case 2:
      return { k: 'body-end', id }
    case 3:
      return {
        k: 'response',
        id,
        head: { status: g.int(1000), statusText: g.text(), headers: g.headers() },
      }
    case 4:
      return { k: 'chunk', id, chunk: g.bytes() }
    case 5:
      return { k: 'end', id }
    case 6:
      return {
        k: 'failed',
        id,
        failure: g.bool()
          ? { _tag: 'Refused', reason: g.text(), message: g.text() }
          : { _tag: 'Failed', message: g.text() },
      }
    case 7:
      return { k: 'cancel', id }
    default:
      return { k: 'credit', id, bytes: g.uint() }
  }
}

function frame(g: Gen): Frame {
  const servers = () => g.list(() => ({ name: g.text(), command: g.text(), args: g.list(g.text) }))
  switch (g.int(12)) {
    case 0:
      return {
        t: 'challenge',
        nonce: g.bytes(),
        suite: g.text(),
        ...(g.bool() ? { exchange: { id: g.text(), offer: g.bytes() } } : {}),
      }
    case 1:
      return {
        t: 'proof',
        machineId: g.text(),
        bootId: g.text(),
        description: {
          os: g.text(),
          arch: g.text(),
          release: g.text(),
          hostname: g.text(),
          programs: g.list(g.text),
        },
        ...(g.bool() ? { exchange: { answer: g.bytes() } } : {}),
        signature: g.bytes(),
      }
    case 2:
      return { t: 'welcome', suite: g.text(), heartbeatMs: g.uint(), localServers: servers() }
    case 3:
      return { t: 'local-servers', localServers: servers() }
    case 4:
      // An MCP message is any JSON value.
      return {
        t: 'mcp',
        message: {
          jsonrpc: '2.0',
          id: g.int(100),
          params: { text: g.text(), list: g.list(g.text) },
        },
      }
    case 5:
      return { t: 'ping' }
    case 6:
      return { t: 'pong' }
    case 7:
      return { t: 'rotate', suite: g.text(), publicKey: g.bytes(), signature: g.bytes() }
    case 8:
      return { t: 'rotated' }
    case 9:
      return {
        t: 'rotation-refused',
        reason: g.pick([
          'bad-signature',
          'suite-unavailable',
          'key-changed',
          'storage-unavailable',
        ] as const),
      }
    default:
      return { t: 'forward', message: forwardMessage(g) }
  }
}

describe('frames', () => {
  test('every frame comes back from its bytes as written, with its version', () => {
    const g = generator(46)
    for (let i = 0; i < 2000; i++) {
      const written = frame(g)
      const version = g.pick(PROTOCOL_VERSIONS)
      expect(decodeFrame(encodeFrame(written, version))).toEqual({ version, frame: written })
    }
  })

  test('a frame in a version this side does not speak is not read', () => {
    const g = generator(45)
    for (let i = 0; i < 200; i++) {
      const version = g.pick([1, 2, 4, 300])
      expect(decodeFrame(encodeFrame(frame(g), version))).toBeNull()
    }
  })

  test('every forwarding message comes back from its bytes as written', () => {
    const g = generator(47)
    for (let i = 0; i < 2000; i++) {
      const written = forwardMessage(g)
      expect(decodeForwardMessage(encodeForwardMessage(written))).toEqual(written)
    }
  })

  test('bytes cut short, or with bytes after the frame, hold no frame', () => {
    const g = generator(48)
    for (let i = 0; i < 300; i++) {
      const bytes = encodeFrame(frame(g), 3)
      const cut = g.int(bytes.length)
      expect(decodeFrame(bytes.subarray(0, cut))).toBeNull()
      const longer = new Uint8Array(bytes.length + 1)
      longer.set(bytes)
      expect(decodeFrame(longer)).toBeNull()
    }
  })

  test('changed bytes are refused or read as some frame, never thrown on', () => {
    const g = generator(49)
    for (let i = 0; i < 2000; i++) {
      const bytes = encodeFrame(frame(g), 3)
      for (let j = 0; j < 3; j++) bytes[g.int(bytes.length)] = g.int(256)
      expect(() => decodeFrame(bytes)).not.toThrow()
      expect(() => decodeForwardMessage(bytes)).not.toThrow()
    }
  })
})

describe('versions', () => {
  test('the machine offers each version it speaks as a subprotocol, and Wica reads only those', () => {
    expect(
      offeredVersions(['wica-machine.3', 'wica-machine.12', 'chat', 'wica-machine.x']),
    ).toEqual([3, 12])
    expect(offeredVersions(PROTOCOL_VERSIONS.map(subprotocol))).toEqual([...PROTOCOL_VERSIONS])
  })

  test('Wica picks the newest version both speak', () => {
    expect(chooseVersion([3, 4, 5], [3, 4])).toEqual({ version: 4 })
    expect(chooseVersion([3], [3])).toEqual({ version: 3 })
  })

  test('without a shared version, the refusal names the older side', () => {
    // A machine from before the binary protocol, or one that offers nothing.
    expect(chooseVersion([1, 2], [3])).toEqual({ update: 'machine' })
    expect(chooseVersion([], [3])).toEqual({ update: 'machine' })
    // A machine newer than Wica.
    expect(chooseVersion([4], [3])).toEqual({ update: 'wica' })
  })
})
