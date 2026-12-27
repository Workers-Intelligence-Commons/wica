// Reads a ZIP file whose entries are stored, from its central directory, as a person's program does.

/** The bytes of each entry by its name. */
export function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  if (view.getUint32(end, true) !== 0x06054b50) throw new Error('the ZIP file has no end')
  const found = new Map<string, Uint8Array>()
  let at = view.getUint32(end + 16, true)
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('an entry is missing')
    const [crc, size] = [view.getUint32(at + 16, true), view.getUint32(at + 24, true)]
    const [name, extra] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true)]
    const start = view.getUint32(at + 42, true)
    const body = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true)
    const held = bytes.subarray(body, body + size)
    if (Bun.hash.crc32(held) !== crc) throw new Error('an entry is damaged')
    found.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), held)
    at += 46 + name + extra
  }
  return found
}

/** What the export of an account says, from its ZIP file. */
export async function accountIn(file: Blob | Response): Promise<Record<string, unknown>> {
  const entry = unzip(new Uint8Array(await file.arrayBuffer())).get('wica.json')
  return JSON.parse(new TextDecoder().decode(entry)) as Record<string, unknown>
}
