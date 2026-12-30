// When Wica takes a sentence for finished as a person talks out loud (ADR 0106), from the sound to
// what leaves the device. The microphone and the resampling of the browser are played: what is left
// unchecked is what a real microphone gives, with the noise its driver takes out.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { openEar } from '../src/voice/ear.ts'

const RATE = 48_000
/** What the browser gives at once. */
const GIVEN = 16_384

let hear: ((samples: Float32Array) => void) | null
let stopped: boolean
const played = ['AudioContext', 'AudioBuffer', 'OfflineAudioContext'] as const
const globals = globalThis as unknown as Record<string, unknown>
let before: Record<string, unknown>
let microphone: PropertyDescriptor | undefined

class PlayedBuffer {
  readonly samples: Float32Array
  readonly sampleRate: number
  constructor({ length, sampleRate }: { length: number; sampleRate: number }) {
    this.samples = new Float32Array(length)
    this.sampleRate = sampleRate
  }
  get duration() {
    return this.samples.length / this.sampleRate
  }
  copyToChannel(chunk: Float32Array, _channel: number, at: number) {
    this.samples.set(chunk, at)
  }
  getChannelData() {
    return this.samples
  }
}

class PlayedContext extends EventTarget {
  sampleRate = RATE
  state = 'running'
  destination = {}
  resume = async () => {}
  async close() {
    this.state = 'closed'
  }
  createScriptProcessor() {
    const node = {
      onaudioprocess: null as ((event: unknown) => void) | null,
      connect: () => {},
    }
    hear = (samples) => node.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } })
    return node
  }
  createMediaStreamSource = () => ({ connect: () => {}, disconnect: () => {} })
}

/** Takes one sample in three, as from 48 000 to 16 000 a second. */
class PlayedOffline {
  destination = {}
  private source: { buffer: PlayedBuffer | null } = { buffer: null }
  private readonly length: number
  private readonly rate: number
  constructor(_channels: number, length: number, rate: number) {
    this.length = length
    this.rate = rate
  }
  createBufferSource() {
    this.source = { buffer: null, connect: () => {}, start: () => {} } as never
    return this.source
  }
  async startRendering() {
    const { samples, sampleRate } = this.source.buffer!
    const step = sampleRate / this.rate
    return {
      getChannelData: () =>
        Float32Array.from({ length: this.length }, (_, i) => samples[Math.floor(i * step)] ?? 0),
    }
  }
}

beforeEach(() => {
  hear = null
  stopped = false
  before = Object.fromEntries(played.map((name) => [name, globals[name]]))
  Object.assign(globals, {
    AudioContext: PlayedContext,
    AudioBuffer: PlayedBuffer,
    OfflineAudioContext: PlayedOffline,
  })
  microphone = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
  const track = Object.assign(new EventTarget(), { enabled: true, stop: () => (stopped = true) })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [track] }) },
  })
})
afterEach(() => {
  for (const name of played)
    if (before[name] === undefined) delete globals[name]
    else globals[name] = before[name]
  if (microphone === undefined)
    delete (navigator as unknown as Record<string, unknown>).mediaDevices
  else Object.defineProperty(navigator, 'mediaDevices', microphone)
})

/** The same noise each time, from -1 to 1. */
function noises() {
  let state = 7
  return () => {
    state = (state * 48_271) % 2_147_483_647
    return (state / 2_147_483_647) * 2 - 1
  }
}
const db = (level: number) => 10 ** (level / 20)
type Sound = (at: number) => number

/** `seconds` of a sound over the noise of a room of `room` decibels. */
function plays(sound: Sound, seconds: number, room: number, noise = noises()): Float32Array {
  return Float32Array.from(
    { length: Math.round(seconds * RATE) },
    (_, i) => sound(i / RATE) + noise() * db(room),
  )
}
const nothing: Sound = () => 0
/** Someone who speaks: four syllables a second, which rise and fall, over a voice of 140 Hz. */
const voice: Sound = (at) =>
  db(-18) * Math.sin(Math.PI * ((at * 4) % 1)) ** 2 * Math.sin(2 * Math.PI * 140 * at)
/** A machine that never stops. */
const hum: Sound = (at) => db(-25) * Math.sin(2 * Math.PI * 100 * at)
/** Something set down on the table, for 60 ms each second and a half. */
const knocks: Sound = (at) => (at % 1.5 < 0.06 ? db(-10) * Math.sin(2 * Math.PI * 300 * at) : 0)

const join = (...parts: Float32Array[]) => {
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

/** Listens to `sound`: when the sentence ended, in seconds, and what left, `null` for nothing. */
async function listens(sound: Float32Array) {
  const signal = new AbortController()
  const ear = await openEar(signal.signal, () => {})
  let left: Blob | null | undefined
  const sentence = ear.sentence().then((said) => (left = said))
  let at: number | null = null
  for (let from = 0; from + GIVEN <= sound.length; from += GIVEN) {
    hear!(sound.slice(from, from + GIVEN))
    for (let turns = 0; turns < 10; turns++) await Promise.resolve()
    if (left !== undefined) {
      at = (from + GIVEN) / RATE
      break
    }
  }
  const sent = left ?? null
  signal.abort()
  await sentence
  return { at, sent, rest: await ear.rest() }
}
/** The seconds a WAV of 16 000 samples a second lasts. */
const lasts = (sound: Blob | null) => (sound === null ? 0 : (sound.size - 44) / 2 / 16_000)

describe('a sentence', () => {
  for (const [where, room] of [
    ['a quiet room', -70],
    ['a room with a fan', -42],
  ] as const) {
    test(`a pause of two seconds inside it does not end it, in ${where}`, async () => {
      const noise = noises()
      const { at, sent } = await listens(
        join(
          plays(nothing, 1, room, noise),
          plays(voice, 2, room, noise),
          plays(nothing, 2, room, noise),
          plays(voice, 2, room, noise),
          plays(nothing, 6, room, noise),
        ),
      )
      // The voice ends at 7 seconds, and the silence that ends it lasts three.
      expect(at).toBeGreaterThanOrEqual(9.8)
      expect(at).toBeLessThan(11)
      // Both parts leave, with the pause, and without the silence around them.
      expect(lasts(sent)).toBeGreaterThan(5.9)
      expect(lasts(sent)).toBeLessThan(7.3)
    })
  }

  test('it leaves once, and the next one is heard after it', async () => {
    const signal = new AbortController()
    const ear = await openEar(signal.signal, () => {})
    for (let nth = 0; nth < 2; nth++) {
      const said = ear.sentence()
      const sound = join(plays(voice, 2, -70), plays(nothing, 4, -70))
      for (let from = 0; from + GIVEN <= sound.length; from += GIVEN)
        hear!(sound.slice(from, from + GIVEN))
      expect(lasts(await said)).toBeGreaterThan(1.8)
    }
    signal.abort()
    expect(await ear.rest()).toBeNull()
    expect(stopped).toBe(true)
  })

  test('one that a press cuts is given back, and does not leave', async () => {
    const { at, sent, rest } = await listens(join(plays(nothing, 1, -70), plays(voice, 2, -70)))
    expect([at, sent]).toEqual([null, null])
    expect(lasts(rest)).toBeGreaterThan(1.8)
  })
})

describe('what is no sentence sends nothing', () => {
  const alone: Readonly<Record<string, Float32Array>> = {
    'a silence': plays(nothing, 30, -90),
    'the noise of a room': plays(nothing, 30, -40),
    'a loud noise': plays(nothing, 30, -15),
    'a machine that hums': plays(hum, 30, -60),
    'a machine that starts': join(plays(nothing, 10, -60), plays(hum, 20, -60)),
    'knocks on the table': plays(knocks, 30, -60),
  }
  for (const [name, sound] of Object.entries(alone))
    test(name, async () => {
      expect(await listens(sound)).toEqual({ at: null, sent: null, rest: null })
    })
})
