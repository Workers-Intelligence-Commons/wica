// Where on the network a request comes from, as what is counted by place sees it.

/**
 * The place of a network address: itself for IPv4, and its /64 for IPv6, since one subscriber has at
 * least that many addresses. `null` for a text that is no address.
 */
export function placeOf(address: string | undefined): string | null {
  const given = address?.trim().toLowerCase().replace(/%.*$/u, '') ?? ''
  const four = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/u.exec(given)?.[1]
  if (four !== undefined && (given === four || given === `::ffff:${four}`)) return four
  const url = `http://[${given}]`
  if (!given.includes(':') || !URL.canParse(url)) return null
  const [head = '', tail = ''] = new URL(url).hostname.slice(1, -1).split('::')
  const [start, end] = [head, tail].map((part) => (part === '' ? [] : part.split(':')))
  const zeros = Array.from({ length: 8 - start!.length - end!.length }, () => '0')
  return [...start!, ...zeros, ...end!].slice(0, 4).join(':')
}

/**
 * The /48 around an IPv6 place, since one line often has a /56, which is 256 places; `null` for an
 * IPv4 one, whose neighbours are other people.
 */
export const blockOf = (place: string): string | null =>
  place.includes(':') ? place.split(':').slice(0, 3).join(':') : null
