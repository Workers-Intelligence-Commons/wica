// A microphone that listens for one sentence at a time (ADR 0106): it gives what was said once the
// person falls silent, and keeps nothing of a silence or of a noise. Between two sentences it hears
// nothing, and the browser does not have to ask for it again.

import { SECONDS_MAX, wavFrom } from './record.ts'
import { levelOf, ROOM_SECONDS, SILENCE_SECONDS, type Speech, speechIn } from './speech.ts'

/** The samples whose level is read at once, some 40 ms. */
const CHUNK = 2048
/** The samples the browser gives at once: enough for a page that is busy for a moment to lose none. */
const GIVEN = CHUNK * 8
/** What is kept around a voice, in seconds, since a word begins and ends lower than its middle. */
const AROUND = 0.5
/**
 * How long the browser takes to know the noise it removes, in seconds. A machine that hums is loud
 * until then and falls after, as a voice does.
 */
const SETTLING = 0.75

export type Ear = {
  /** Listens until the person said something; `null` once the ear is closed. */
  readonly sentence: () => Promise<Blob | null>
  /** What was said since the last sentence, once the ear is closed; `null` when nothing was. */
  readonly rest: () => Promise<Blob | null>
}

/**
 * Opens the microphone until `signal`, which releases it at once. It rejects when the person refuses
 * it. `onLost` hears that it stopped by itself. Call it from a press, which lets the page play and
 * record.
 */
export async function openEar(signal: AbortSignal, onLost: () => void): Promise<Ear> {
  const context = new AudioContext()
  signal.addEventListener('abort', () => void context.close(), { once: true })
  const microphone = await navigator.mediaDevices.getUserMedia({
    // A gain that follows the voice also makes the noise of the room rise in each silence.
    audio: { autoGainControl: false, echoCancellation: true, noiseSuppression: true },
  })
  const tracks = microphone.getTracks()
  const release = () => {
    for (const track of tracks) track.stop()
  }
  if (signal.aborted) release()
  else {
    signal.addEventListener('abort', release, { once: true })
    await context.resume()
  }
  const lost = () => {
    if (!signal.aborted) onLost()
  }
  for (const track of tracks) track.addEventListener('ended', lost)
  context.addEventListener('statechange', () => {
    if (context.state !== 'running') lost()
  })

  const rate = context.sampleRate / CHUNK
  let chunks: Float32Array<ArrayBuffer>[] = []
  let levels: number[] = []
  /** How many of them came before the browser knew the noise. */
  let early = Math.round(SETTLING * rate)
  /** Where someone speaks in what was heard, but for a noise that only fell as it was known. */
  const spoken = (): Speech | null => {
    const speech = speechIn(levels, rate)
    return speech === null || speech.to <= early ? null : speech
  }
  let heard: ((speech: Speech | null) => void) | null = null
  const hears = (on: boolean) => {
    for (const track of tracks) track.enabled = on
  }
  hears(false)
  signal.addEventListener('abort', () => heard?.(null), { once: true })

  const take = (samples: Float32Array) => {
    for (let from = 0; from < samples.length; from += CHUNK) {
      const chunk = samples.slice(from, from + CHUNK)
      const level = levelOf(chunk)
      // The microphone gives zeros until it is on again: they are not the noise of the room.
      if (levels.length === 0 && level === -Infinity) continue
      chunks.push(chunk)
      levels.push(level)
    }
    const speech = spoken()
    if (speech === null) {
      const over = Math.max(0, levels.length - Math.round(ROOM_SECONDS * rate))
      chunks = chunks.slice(over)
      levels = levels.slice(over)
      early = Math.max(0, early - over)
    } else if (
      levels.length - speech.to >= SILENCE_SECONDS * rate ||
      levels.length - speech.from >= (SECONDS_MAX - AROUND) * rate
    )
      heard?.(speech)
  }

  const cut = ({ from, to }: Speech): Promise<Blob | null> => {
    const around = Math.round(AROUND * rate)
    const said = chunks.slice(Math.max(0, from - around), to + around)
    chunks = []
    levels = []
    early = 0
    const sound = new AudioBuffer({
      length: said.length * CHUNK,
      sampleRate: context.sampleRate,
      numberOfChannels: 1,
    })
    said.forEach((chunk, i) => sound.copyToChannel(chunk, 0, i * CHUNK))
    return wavFrom(sound, SECONDS_MAX)
  }

  if (!signal.aborted) {
    // The policy of the page takes scripts from files alone, which an audio worklet would need. This
    // node is heard without one, and in a page behind others, where a timer is held back.
    const node = context.createScriptProcessor(GIVEN, 1, 1)
    node.onaudioprocess = ({ inputBuffer }) => {
      if (heard !== null) take(inputBuffer.getChannelData(0))
    }
    const source = context.createMediaStreamSource(microphone)
    source.connect(node)
    // Some browsers forget a source that nothing names any more.
    signal.addEventListener('abort', () => source.disconnect(), { once: true })
    // It gives no sound of its own, and works only where a sound would go.
    node.connect(context.destination)
  }

  return {
    async sentence() {
      if (signal.aborted) return null
      hears(true)
      const speech = await new Promise<Speech | null>((resolve) => {
        heard = resolve
      })
      heard = null
      hears(false)
      return speech === null ? null : cut(speech)
    },
    async rest() {
      const speech = spoken()
      return speech === null ? null : cut(speech)
    },
  }
}
