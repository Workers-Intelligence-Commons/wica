// The messages between a machine's Durable Object in Miniflare and the suite's fake machine: a
// first byte that says what follows, then JSON for the object's calls, or a forwarding message
// in its binary encoding.

import type { LocalServerConfig, ToolResult } from '../../src/machines/port.ts'

export const CONTROL = 0
export const FORWARD = 1

export type Control =
  | { readonly k: 'attached' }
  | {
      readonly k: 'call'
      readonly id: number
      readonly tool: string
      readonly input: Record<string, unknown>
    }
  | { readonly k: 'abort'; readonly id: number }
  | { readonly k: 'result'; readonly id: number; readonly result: ToolResult }
  | { readonly k: 'lost'; readonly id: number; readonly message: string }
  | { readonly k: 'push'; readonly servers: readonly LocalServerConfig[] }
  | { readonly k: 'close' }

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function framed(kind: typeof CONTROL, control: Control): Uint8Array
export function framed(kind: typeof FORWARD, bytes: Uint8Array): Uint8Array
export function framed(kind: number, payload: Control | Uint8Array): Uint8Array {
  const bytes = payload instanceof Uint8Array ? payload : encoder.encode(JSON.stringify(payload))
  const out = new Uint8Array(bytes.length + 1)
  out[0] = kind
  out.set(bytes, 1)
  return out
}

export function unframed(
  data: unknown,
):
  | { readonly kind: typeof CONTROL; readonly control: Control }
  | { readonly kind: typeof FORWARD; readonly bytes: Uint8Array }
  | null {
  const bytes =
    data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : ArrayBuffer.isView(data)
        ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : null
  if (bytes === null || bytes.length === 0) return null
  if (bytes[0] === FORWARD) return { kind: FORWARD, bytes: bytes.slice(1) }
  return { kind: CONTROL, control: JSON.parse(decoder.decode(bytes.subarray(1))) as Control }
}
