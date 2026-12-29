// The one form a recording has, WAV of one voice at 16 000 samples of two bytes a second, so that
// its length, which is what a dictation costs, is read from its bytes and not from who sends it.

const HEADER = 44
const RATE = 16_000
const SECOND = RATE * 2
/** The longest dictation, which the page stops by itself. */
export const RECORDING_SECONDS_MAX = 600
export const RECORDING_BYTES_MAX = HEADER + RECORDING_SECONDS_MAX * SECOND

/** How many seconds a recording lasts; `null` when it is not one of this form, whole. */
export function secondsOf(recording: Uint8Array): number | null {
  if (recording.length <= HEADER || recording.length > RECORDING_BYTES_MAX) return null
  const view = new DataView(recording.buffer, recording.byteOffset, recording.byteLength)
  const word = (at: number) => String.fromCharCode(...recording.subarray(at, at + 4))
  const sound = recording.length - HEADER
  const whole =
    word(0) === 'RIFF' &&
    view.getUint32(4, true) === recording.length - 8 &&
    word(8) === 'WAVE' &&
    word(12) === 'fmt ' &&
    view.getUint32(16, true) === 16 &&
    view.getUint16(20, true) === 1 &&
    view.getUint16(22, true) === 1 &&
    view.getUint32(24, true) === RATE &&
    view.getUint32(28, true) === SECOND &&
    view.getUint16(32, true) === 2 &&
    view.getUint16(34, true) === 16 &&
    word(36) === 'data' &&
    view.getUint32(40, true) === sound &&
    sound % 2 === 0
  return whole ? sound / SECOND : null
}
