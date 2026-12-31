// The one rule that hides secrets in what a call shows (ADR 0013, ADR 0060): Wica hides the values
// it knows to be secrets, exactly, wherever they appear, and guesses nothing from the text. A value
// is known because Wica stores it, because a person gave it to one call, or because the call sent
// it to a server that repeats it. Pure.

import { HIDDEN } from '@workers-intelligence-commons/wica-client/api'

export { HIDDEN }

/** Shorter values say nothing by themselves, and hiding them would take ordinary words out of a text. */
export const KNOWN_MIN = 8

const encoder = new TextEncoder()

/** Bytes as a text of one character per byte, so that a pattern finds bytes in them. */
const binary = (bytes: Uint8Array): string => {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return text
}
const unbinary = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(text, (char) => char.charCodeAt(0))

/**
 * The part of the base64 of any text around `secret` that only `secret` decides, when `before`
 * bytes precede it in its group of three.
 */
function base64Core(secret: Uint8Array, before: number): string {
  const encoded = btoa(binary(new Uint8Array([...new Uint8Array(before), ...secret])))
  const whole = Math.floor(((before + secret.length) * 8) / 6)
  return encoded.slice(Math.ceil((before * 8) / 6), whole)
}

/** `value` escaped in an address; itself when it has no such form, as half of a pair of UTF-16. */
function addressOf(value: string): string {
  try {
    return encodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * How `values` may be written, the longest first: as they are, escaped in an address or in JSON,
 * and in base64 at any place of a longer text. Any other way to write one, such as cut in two or
 * in hexadecimal, is not known here.
 */
export function formsOf(values: Iterable<string>): string[] {
  const forms = [...values]
    .filter((it) => it.length >= KNOWN_MIN)
    .flatMap((value) => {
      const encoded = [0, 1, 2].map((before) => base64Core(encoder.encode(value), before))
      const address = addressOf(value)
      return [
        value,
        address,
        address.replaceAll(/%[\dA-F]{2}/gu, (it) => it.toLowerCase()),
        new URLSearchParams([['', value]]).toString().slice(1),
        JSON.stringify(value).slice(1, -1),
        ...encoded,
        ...encoded.map((it) => it.replaceAll('+', '-').replaceAll('/', '_')),
      ]
    })
  return [...new Set(forms)]
    .filter((it) => it.length >= KNOWN_MIN)
    .toSorted((a, b) => b.length - a.length)
}

/** One pattern that finds any of `forms`, the longest where several start at one place. */
const patternOf = (forms: readonly string[]): RegExp | null =>
  forms.length === 0
    ? null
    : new RegExp(
        forms.map((form) => form.replaceAll(/[\\^$.*+?()[\]{}|/]/gu, '\\$&')).join('|'),
        'g',
      )

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

/**
 * Values Wica knows to be secrets, and the way to hide them. They stay inside: nothing reads them
 * back, and what is hidden is marked with `HIDDEN`.
 */
export class Known {
  /** Nothing is known: everything passes as it is. */
  static readonly NONE = new Known([])

  static of(values: Iterable<string>): Known {
    return new Known(formsOf(values))
  }

  readonly #text: RegExp | null
  readonly #bytes: RegExp | null
  /** The bytes of the longest form. */
  readonly #longest: number

  private constructor(forms: readonly string[]) {
    this.#text = patternOf(forms)
    // The same forms as the bytes of UTF-8 that write them.
    const written = forms
      .map((form) => binary(encoder.encode(form)))
      .toSorted((a, b) => b.length - a.length)
    this.#bytes = patternOf(written)
    this.#longest = written[0]?.length ?? 0
  }

  /** `text` with the mark wherever it holds a known value. */
  text(text: string): string {
    return this.#text === null ? text : text.replace(this.#text, HIDDEN)
  }

  /** `bytes` with the bytes of the mark wherever they hold a known value; the same bytes when none. */
  bytes(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    if (this.#bytes === null) return bytes
    const read = binary(bytes)
    const shown = read.replace(this.#bytes, binary(encoder.encode(HIDDEN)))
    return shown === read ? bytes : unbinary(shown)
  }

  /**
   * Hides in bytes that pass what `bytes` hides in the whole of them, holding back only as many as
   * a known value may still begin in; `null` when nothing is known, so they may pass as they are.
   */
  stream(): TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>> | null {
    if (this.#bytes === null) return null
    const pattern = new RegExp(this.#bytes)
    const mark = binary(encoder.encode(HIDDEN))
    let held = ''
    /** What may leave of `text`: every match that starts before `end` is whole there. */
    const pass = (text: string, end: number): string => {
      let shown = ''
      let from = 0
      pattern.lastIndex = 0
      for (let found = pattern.exec(text); found && found.index < end; found = pattern.exec(text)) {
        shown += text.slice(from, found.index) + mark
        from = found.index + found[0].length
      }
      const kept = Math.max(from, end)
      held = text.slice(kept)
      return shown + text.slice(from, kept)
    }
    return new TransformStream({
      transform: (chunk, controller) => {
        const text = held + binary(chunk)
        const shown = pass(text, Math.max(0, text.length - this.#longest + 1))
        if (shown !== '') controller.enqueue(unbinary(shown))
      },
      flush: (controller) => {
        const shown = pass(held, held.length)
        if (shown !== '') controller.enqueue(unbinary(shown))
      },
    })
  }

  /** `value`, as JSON holds it, with the mark wherever a text or the name of a field holds a known value. */
  value<A>(value: A): A {
    if (this.#text === null) return value
    const hide = (it: unknown): unknown =>
      typeof it === 'string'
        ? this.text(it)
        : Array.isArray(it)
          ? it.map(hide)
          : isPlain(it)
            ? Object.fromEntries(
                Object.entries(it).map(([key, held]) => [this.text(key), hide(held)]),
              )
            : it
    return hide(value) as A
  }
}
