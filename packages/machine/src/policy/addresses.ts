// IP addresses and ranges, for the destinations a machine forwards HTTP requests to (ADR 0047).

/** An address as its bytes: 4 for IPv4, 16 for IPv6. An IPv4-mapped IPv6 address is its IPv4. */
export type Address = Uint8Array

function parseIpv4(text: string): Address | null {
  const parts = text.split('.')
  if (parts.length !== 4) return null
  const bytes = parts.map((p) => (/^(0|[1-9]\d{0,2})$/.test(p) ? Number(p) : Number.NaN))
  return bytes.every((b) => b >= 0 && b <= 255) ? Uint8Array.from(bytes) : null
}

/** The 16-bit groups of one side of `::` in an IPv6 address, or `null` when it holds none. */
function groupsOf(half: string): number[] | null {
  if (half === '') return []
  const out: number[] = []
  const parts = half.split(':')
  for (const [i, part] of parts.entries()) {
    if (i === parts.length - 1 && part.includes('.')) {
      const v4 = parseIpv4(part)
      if (v4 === null) return null
      out.push(((v4[0] ?? 0) << 8) | (v4[1] ?? 0), ((v4[2] ?? 0) << 8) | (v4[3] ?? 0))
    } else if (/^[0-9a-f]{1,4}$/i.test(part)) out.push(Number.parseInt(part, 16))
    else return null
  }
  return out
}

function parseIpv6(text: string): Address | null {
  const unzoned = text.split('%')[0] ?? ''
  const halves = unzoned.split('::')
  if (halves.length > 2) return null
  const head = groupsOf(halves[0] ?? '')
  const tail = halves.length === 2 ? groupsOf(halves[1] ?? '') : []
  if (head === null || tail === null) return null
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const all = [...head, ...Array.from({ length: missing }, () => 0), ...tail]
  const bytes = new Uint8Array(16)
  for (const [i, group] of all.entries()) {
    bytes[2 * i] = group >> 8
    bytes[2 * i + 1] = group & 0xff
  }
  // An IPv4-mapped address is the IPv4 address it maps.
  if (bytes.subarray(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff)
    return bytes.slice(12)
  return bytes
}

/** The address `text` writes, with or without the brackets of a URL; `null` for a name. */
export function parseAddress(text: string): Address | null {
  const bare = text.startsWith('[') && text.endsWith(']') ? text.slice(1, -1) : text
  return bare.includes(':') ? parseIpv6(bare) : parseIpv4(bare)
}

export type Range = { readonly base: Address; readonly bits: number }

/** The range `text` writes, such as `10.0.0.0/8` or `[fd7a::]/48`; a lone address is a range of one. */
export function parseRange(text: string): Range | null {
  const at = text.lastIndexOf('/')
  const base = parseAddress(at < 0 ? text : text.slice(0, at))
  if (base === null) return null
  if (at < 0) return { base, bits: base.length * 8 }
  const bits = /^\d{1,3}$/.test(text.slice(at + 1)) ? Number(text.slice(at + 1)) : Number.NaN
  return bits >= 0 && bits <= base.length * 8 ? { base, bits } : null
}

export function inRange(address: Address, range: Range): boolean {
  if (address.length !== range.base.length) return false
  for (let bit = 0; bit < range.bits; bit++) {
    const mask = 0x80 >> (bit % 8)
    const byte = Math.floor(bit / 8)
    if (((address[byte] ?? 0) & mask) !== ((range.base[byte] ?? 0) & mask)) return false
  }
  return true
}

/** The 16 bytes of an IPv6 address written in groups, for the ranges below. */
const v6 = (...groups: number[]): Address =>
  Uint8Array.from(groups.flatMap((g) => [g >> 8, g & 0xff]))

/**
 * Where cloud providers serve the metadata of a virtual machine: the link-local addresses, those
 * of IPv4 reached through NAT64 (64:ff9b::/96 carries an IPv4 address in its last 32 bits) or
 * written as IPv4-mapped IPv6, and AWS's metadata address over IPv6. A machine never forwards to
 * one, whatever its settings say (ADR 0047).
 */
const METADATA: readonly Range[] = [
  { base: Uint8Array.from([169, 254, 0, 0]), bits: 16 },
  { base: v6(0xfe80, 0, 0, 0, 0, 0, 0, 0), bits: 10 },
  { base: v6(0x64, 0xff9b, 0, 0, 0, 0, 0xa9fe, 0), bits: 112 },
  // `parseAddress` turns these into IPv4, but an address can arrive as its 16 bytes.
  { base: v6(0, 0, 0, 0, 0, 0xffff, 0xa9fe, 0), bits: 112 },
  { base: v6(0xfd00, 0x0ec2, 0, 0, 0, 0, 0, 0x254), bits: 128 },
]

export const isMetadataAddress = (address: Address): boolean =>
  METADATA.some((range) => inRange(address, range))

/** The text of an address, as a URL writes its host. */
export function formatAddress(address: Address): string {
  if (address.length === 4) return address.join('.')
  const groups = Array.from({ length: 8 }, (_, i) =>
    (((address[2 * i] ?? 0) << 8) | (address[2 * i + 1] ?? 0)).toString(16),
  )
  return `[${groups.join(':')}]`
}
