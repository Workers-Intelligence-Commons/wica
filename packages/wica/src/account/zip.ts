// A ZIP file written as it is read: its entries pass one after the other, stored without
// compression, and nothing of them is held. Every size and checksum follows its entry, since it is
// known only then.

/** One file of a ZIP, of less than 4 GB. */
export type ZipEntry = {
  readonly name: string
  readonly body: ReadableStream<Uint8Array<ArrayBuffer>>
}

const TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value
})

function crc32(bytes: Uint8Array, before: number): number {
  let crc = ~before
  for (const byte of bytes) crc = (crc >>> 8) ^ (TABLE[(crc ^ byte) & 0xff] as number)
  return ~crc >>> 0
}

/** Little-endian fields, each a value and its size in bytes. */
function fields(...values: readonly (readonly [value: number, size: 2 | 4 | 8])[]) {
  const bytes = new Uint8Array(values.reduce((sum, [, size]) => sum + size, 0))
  const view = new DataView(bytes.buffer)
  let at = 0
  for (const [value, size] of values) {
    if (size === 2) view.setUint16(at, value, true)
    else if (size === 4) view.setUint32(at, value, true)
    else view.setBigUint64(at, BigInt(value), true)
    at += size
  }
  return bytes
}

/** The largest value of a field of 4 bytes, which says that the real one is in the ZIP64 field. */
const MAX = 0xffffffff
/** Sizes follow the entry, and names are UTF-8. */
const FLAGS = 0x0808
const VERSION = 45
/** 1 January 1980, the first date the format has: the entries say no date. */
const NO_DATE = 0x0021

async function* pieces(entries: AsyncIterable<ZipEntry>): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const central: Uint8Array<ArrayBuffer>[] = []
  let at = 0
  for await (const { name, body } of entries) {
    const start = at
    const named = new TextEncoder().encode(name)
    // An entry this far says every number of its own in 8 bytes, since some programs read the
    // sizes that follow it by the width of the numbers of the directory.
    const far = start >= MAX
    const wide = far ? fields([1, 2], [16, 2], [0, 8], [0, 8]) : new Uint8Array()
    const unknown = far ? MAX : 0
    const head = fields(
      [0x04034b50, 4],
      [VERSION, 2],
      [FLAGS, 2],
      [0, 2],
      [0, 2],
      [NO_DATE, 2],
      [0, 4],
      [unknown, 4],
      [unknown, 4],
      [named.length, 2],
      [wide.length, 2],
    )
    let crc = 0
    let size = 0
    const reader = body.getReader()
    try {
      yield head
      yield named
      yield wide
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        crc = crc32(value, crc)
        size += value.length
        if (size >= MAX) throw new Error(`${name} is too large for the ZIP`)
        yield value
      }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
    const tail = fields([0x08074b50, 4], [crc, 4], [size, far ? 8 : 4], [size, far ? 8 : 4])
    yield tail
    at += head.length + named.length + wide.length + size + tail.length
    const more = far ? fields([1, 2], [24, 2], [size, 8], [size, 8], [start, 8]) : new Uint8Array()
    central.push(
      fields(
        [0x02014b50, 4],
        [VERSION, 2],
        [VERSION, 2],
        [FLAGS, 2],
        [0, 2],
        [0, 2],
        [NO_DATE, 2],
        [crc, 4],
        [far ? MAX : size, 4],
        [far ? MAX : size, 4],
        [named.length, 2],
        [more.length, 2],
        [0, 2],
        [0, 2],
        [0, 2],
        [0, 4],
        [Math.min(start, MAX), 4],
      ),
      named,
      more,
    )
  }
  const count = central.length / 3
  const size = central.reduce((sum, piece) => sum + piece.length, 0)
  yield* central
  if (count >= 0xffff || at >= MAX || size >= MAX) {
    yield fields(
      [0x06064b50, 4],
      [44, 8],
      [VERSION, 2],
      [VERSION, 2],
      [0, 4],
      [0, 4],
      [count, 8],
      [count, 8],
      [size, 8],
      [at, 8],
    )
    yield fields([0x07064b50, 4], [0, 4], [at + size, 8], [1, 4])
  }
  const few = Math.min(count, 0xffff)
  yield fields(
    [0x06054b50, 4],
    [0, 2],
    [0, 2],
    [few, 2],
    [few, 2],
    [Math.min(size, MAX), 4],
    [Math.min(at, MAX), 4],
    [0, 2],
  )
}

/** The ZIP file of `entries`; it fails, unfinished, when one of them fails. */
export function zipped(entries: AsyncIterable<ZipEntry>): ReadableStream<Uint8Array<ArrayBuffer>> {
  const written = pieces(entries)
  return new ReadableStream(
    {
      async pull(controller) {
        const { done, value } = await written.next()
        if (done) controller.close()
        else controller.enqueue(value)
      },
      cancel: async () => void (await written.return(undefined)),
    },
    { highWaterMark: 0 },
  )
}
