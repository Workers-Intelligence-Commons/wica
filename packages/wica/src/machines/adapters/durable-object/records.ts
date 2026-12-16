// The records a forwarded request and its response cross a Durable Object's fetch in: a head,
// the body's bytes as they come, then an end or a failure. A stream that stops without its end
// was cut, so a cut body is never taken for a whole one.

export const HEAD = 1
export const DATA = 2
export const END = 3
export const FAIL = 4

export type RecordType = typeof HEAD | typeof DATA | typeof END | typeof FAIL
export type BodyRecord = { readonly type: RecordType; readonly payload: Uint8Array }

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function record(
  type: RecordType,
  payload: Uint8Array = new Uint8Array(0),
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(5 + payload.length)
  out[0] = type
  new DataView(out.buffer).setUint32(1, payload.length)
  out.set(payload, 5)
  return out
}

export const jsonRecord = (type: typeof HEAD | typeof FAIL, value: unknown) =>
  record(type, encoder.encode(JSON.stringify(value)))

export const readJson = (r: BodyRecord): unknown => JSON.parse(decoder.decode(r.payload))

/** The records of `stream`, one at a time; `null` once the stream ends. */
export function recordReader(stream: ReadableStream<Uint8Array>): {
  next(): Promise<BodyRecord | null>
  cancel(reason?: unknown): Promise<void>
} {
  const reader = stream.getReader()
  let buffer = new Uint8Array(0)
  const fill = async (size: number): Promise<boolean> => {
    while (buffer.length < size) {
      const { done, value } = await reader.read()
      if (done) return false
      const joined = new Uint8Array(buffer.length + value.length)
      joined.set(buffer)
      joined.set(value, buffer.length)
      buffer = joined
    }
    return true
  }
  return {
    async next() {
      if (!(await fill(5))) {
        if (buffer.length > 0) throw new Error('a record was cut')
        return null
      }
      const type = buffer[0] as RecordType
      const length = new DataView(buffer.buffer, buffer.byteOffset).getUint32(1)
      if (!(await fill(5 + length))) throw new Error('a record was cut')
      const payload = buffer.slice(5, 5 + length)
      buffer = buffer.slice(5 + length)
      return { type, payload }
    },
    cancel: (reason) => reader.cancel(reason),
  }
}

/**
 * The records of a body: its bytes as `DATA`, then `END`; a body that fails to read sends `FAIL`
 * with what `failure` makes of the error. Cancelling the records cancels the body.
 */
export function bodyRecords(
  body: ReadableStream<Uint8Array>,
  failure: (error: unknown) => unknown,
  first?: Uint8Array,
): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let sentFirst = first === undefined
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (!sentFirst) {
          sentFirst = true
          return controller.enqueue(first as Uint8Array)
        }
        try {
          const { done, value } = await reader.read()
          if (done) {
            controller.enqueue(record(END))
            controller.close()
          } else controller.enqueue(record(DATA, value))
        } catch (error) {
          controller.enqueue(jsonRecord(FAIL, failure(error)))
          controller.close()
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  )
}

/**
 * The body the `DATA` records of `records` carry, until `END`. `FAIL`, or records that stop
 * without `END`, error it with what `failed` makes of the failure or of the cut.
 */
export function bodyOf(
  records: ReturnType<typeof recordReader>,
  failed: (failure: unknown | null) => unknown,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        let next: BodyRecord | null
        try {
          next = await records.next()
        } catch {
          next = null
        }
        if (next?.type === DATA) controller.enqueue(next.payload)
        else if (next?.type === END) controller.close()
        else controller.error(failed(next?.type === FAIL ? readJson(next) : null))
      },
      cancel: (reason) => records.cancel(reason),
    },
    { highWaterMark: 0 },
  )
}
