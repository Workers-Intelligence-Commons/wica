// The binary encoding of the link's frames (ADR 0046): unsigned integers as variable-length
// integers (seven bits a byte, low bits first), bytes and text with their length first, and lists
// with their count first. Web-standard APIs only: Wica runs this code on Cloudflare Workers.

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

/** The largest integer a varint of this codec holds: JavaScript's safe integers. */
const MAX_VARINT_BYTES = 8

export class Writer {
  #buffer = new Uint8Array(256)
  #length = 0

  #reserve(extra: number) {
    if (this.#length + extra <= this.#buffer.length) return
    let size = this.#buffer.length * 2
    while (size < this.#length + extra) size *= 2
    const grown = new Uint8Array(size)
    grown.set(this.#buffer.subarray(0, this.#length))
    this.#buffer = grown
  }

  uint(value: number): this {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${value} is no uint`)
    this.#reserve(MAX_VARINT_BYTES)
    let rest = value
    while (rest >= 0x80) {
      this.#buffer[this.#length++] = (rest % 0x80) | 0x80
      rest = Math.floor(rest / 0x80)
    }
    this.#buffer[this.#length++] = rest
    return this
  }

  bool(value: boolean): this {
    return this.uint(value ? 1 : 0)
  }

  bytes(value: Uint8Array): this {
    this.uint(value.length)
    this.#reserve(value.length)
    this.#buffer.set(value, this.#length)
    this.#length += value.length
    return this
  }

  text(value: string): this {
    return this.bytes(encoder.encode(value))
  }

  list<T>(values: readonly T[], write: (writer: this, value: T) => void): this {
    this.uint(values.length)
    for (const value of values) write(this, value)
    return this
  }

  /** `value` after a presence flag, or the flag alone when it is `undefined` or `null`. */
  optional<T>(value: T | undefined | null, write: (writer: this, value: T) => void): this {
    if (value === undefined || value === null) return this.bool(false)
    this.bool(true)
    write(this, value)
    return this
  }

  done(): Uint8Array<ArrayBuffer> {
    return this.#buffer.slice(0, this.#length)
  }
}

/** Thrown by a `Reader` on bytes that do not hold what it reads; the decoder turns it into `null`. */
export class Malformed extends Error {
  override name = 'Malformed'
}

export class Reader {
  readonly #bytes: Uint8Array
  #at = 0

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes
  }

  get done(): boolean {
    return this.#at === this.#bytes.length
  }

  uint(): number {
    let value = 0
    let scale = 1
    for (let i = 0; i < MAX_VARINT_BYTES; i++) {
      const byte = this.#bytes[this.#at++]
      if (byte === undefined) throw new Malformed('a number ends early')
      value += (byte & 0x7f) * scale
      if (byte < 0x80) {
        if (!Number.isSafeInteger(value)) throw new Malformed('a number is too large')
        return value
      }
      scale *= 0x80
    }
    throw new Malformed('a number is too long')
  }

  bool(): boolean {
    const value = this.uint()
    if (value > 1) throw new Malformed('a flag is neither 0 nor 1')
    return value === 1
  }

  bytes(): Uint8Array<ArrayBuffer> {
    const length = this.uint()
    if (this.#at + length > this.#bytes.length) throw new Malformed('bytes end early')
    const value = this.#bytes.slice(this.#at, this.#at + length)
    this.#at += length
    return value
  }

  text(): string {
    try {
      return decoder.decode(this.bytes())
    } catch (error) {
      if (error instanceof Malformed) throw error
      throw new Malformed('a text is not UTF-8')
    }
  }

  list<T>(read: (reader: this) => T): T[] {
    const count = this.uint()
    // Each item takes at least one byte, so a count beyond the bytes left is a lie.
    if (count > this.#bytes.length - this.#at)
      throw new Malformed('a list is longer than its bytes')
    return Array.from({ length: count }, () => read(this))
  }

  optional<T>(read: (reader: this) => T): T | undefined {
    return this.bool() ? read(this) : undefined
  }
}
