/** A silent recording of the one form Wica takes, `seconds` long. */
export function recording(seconds: number): Uint8Array<ArrayBuffer> {
  const sound = seconds * 32_000
  const bytes = new Uint8Array(44 + sound)
  const view = new DataView(bytes.buffer)
  const word = (at: number, text: string) =>
    bytes.set(
      [...text].map((it) => it.charCodeAt(0)),
      at,
    )
  word(0, 'RIFF')
  view.setUint32(4, 36 + sound, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16_000, true)
  view.setUint32(28, 32_000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  word(36, 'data')
  view.setUint32(40, sound, true)
  return bytes
}
