// A recording of the microphone, and the one form Wica takes it in: WAV of one voice at 16 000
// samples a second, made here from whatever the browser records. One part of the page has the
// microphone at a time.

import { useSyncExternalStore } from 'react'

const RATE = 16_000
const HEADER = 44
/** As long as Wica takes one, in seconds. */
export const SECONDS_MAX = 600

/** The samples of a voice, from -1 to 1, as a WAV file. */
export function wavOf(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(HEADER + samples.length * 2))
  const word = (at: number, text: string) => {
    for (const [i, letter] of [...text].entries()) view.setUint8(at + i, letter.charCodeAt(0))
  }
  word(0, 'RIFF')
  view.setUint32(4, view.byteLength - 8, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  word(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (const [i, sample] of samples.entries()) {
    const level = Math.max(-1, Math.min(1, sample))
    view.setInt16(HEADER + i * 2, Math.round(level * 32_767), true)
  }
  return new Blob([view.buffer as ArrayBuffer], { type: 'audio/wav' })
}

/** What was recorded, whatever its form, as a WAV of at most `seconds`; `null` when it is empty. */
async function converted(recorded: Blob, seconds: number): Promise<Blob | null> {
  const context = new OfflineAudioContext(1, 1, RATE)
  return wavFrom(await context.decodeAudioData(await recorded.arrayBuffer()), seconds)
}

/** A sound of any rate as a WAV of at most `seconds`; `null` when it is empty. */
export async function wavFrom(sound: AudioBuffer, seconds: number): Promise<Blob | null> {
  const length = Math.min(Math.floor(sound.duration * RATE), seconds * RATE)
  if (length === 0) return null
  const mixed = new OfflineAudioContext(1, length, RATE)
  const source = mixed.createBufferSource()
  source.buffer = sound
  source.connect(mixed.destination)
  source.start()
  return wavOf((await mixed.startRendering()).getChannelData(0))
}

export type Recorder = {
  /** Ends it and gives what was said; `null` when nothing was. */
  readonly stop: () => Promise<Blob | null>
  /** Ends it and forgets it. */
  readonly cancel: () => void
}

/** Whether this page may ask for the microphone at all: a page without HTTPS may not. */
export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && navigator.mediaDevices?.getUserMedia !== undefined

type MicrophoneUse = 'dictates' | 'talks'
let use: MicrophoneUse | null = null
const listeners = new Set<() => void>()
const uses = (next: MicrophoneUse | null) => {
  use = next
  for (const listener of listeners) listener()
}

/** Says what the microphone serves, until the returned function is called. */
export function holdMicrophone(by: MicrophoneUse): () => void {
  uses(by)
  return () => {
    if (use === by) uses(null)
  }
}

/** What the microphone serves now. */
export const useMicrophone = (): MicrophoneUse | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => use,
    () => null,
  )

/** Begins to record, for at most `seconds`; it rejects when the person refuses the microphone. */
export async function record(seconds: number): Promise<Recorder> {
  const microphone = await navigator.mediaDevices.getUserMedia({ audio: true })
  const recorder = new MediaRecorder(microphone)
  const heard: Blob[] = []
  recorder.ondataavailable = ({ data }) => void heard.push(data)
  const ended = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      // The light of the microphone goes off at once.
      for (const track of microphone.getTracks()) track.stop()
      resolve()
    }
  })
  recorder.start()
  const end = () => {
    if (recorder.state !== 'inactive') recorder.stop()
    return ended
  }
  return {
    async stop() {
      await end()
      return converted(new Blob(heard, { type: recorder.mimeType }), seconds)
    },
    cancel: () => void end(),
  }
}
