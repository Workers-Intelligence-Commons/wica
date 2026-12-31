import type { Token } from './tokens.ts'

export type Point = readonly [number, number]

// One scrap of paper: a polygon filled with one token. The crab is only these.
export interface Scrap {
  token: Token
  points: readonly Point[]
  // What the scrap is, for scraps an animation or a test may look for:
  // "eye", "pupil", "lens", "mouth", "hat", "card", "swing" for what a raised claw
  // moves, "rise1" to "rise3" for what floats up, "mark".
  part?: string
}

export function hash(text: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

// A small deterministic generator (mulberry32) seeded from a string.
export function random(seed: string): () => number {
  let a = hash(seed)
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The uneven edge of paper cut by hand: one point added in the middle of each
// long edge, pushed off the line. The jitter comes from the scrap's name, not
// from the agent, so every crab has the same scraps.
export function cut(points: readonly Point[], name: string, amp: number): Point[] {
  if (!amp) return [...points]
  const r = random(`cut:${name}`)
  const out: Point[] = []
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!
    out.push(p)
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    const len = Math.hypot(dx, dy)
    if (len < 9) return
    const off = (r() * 2 - 1) * amp
    const t = 0.35 + r() * 0.3
    out.push([p[0] + dx * t + (-dy / len) * off, p[1] + dy * t + (dx / len) * off])
  })
  return out
}

// A straight scrap from one point to another, w1 wide at the start and w2 at
// the end, its ends cut square.
export function bar(x1: number, y1: number, x2: number, y2: number, w1: number, w2 = w1): Point[] {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const nx = -(y2 - y1) / len
  const ny = (x2 - x1) / len
  return [
    [x1 + (nx * w1) / 2, y1 + (ny * w1) / 2],
    [x2 + (nx * w2) / 2, y2 + (ny * w2) / 2],
    [x2 - (nx * w2) / 2, y2 - (ny * w2) / 2],
    [x1 - (nx * w1) / 2, y1 - (ny * w1) / 2],
  ]
}

// A polygon around an ellipse, made of short straight cuts, never a curve,
// like the C of the WIC monogram. Angles in degrees, 0 to the right and 90
// downwards; a whole turn when from and to are left out.
export function ngon(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  n: number,
  from?: number,
  to?: number,
): Point[] {
  const whole = from === undefined || to === undefined
  const a0 = whole ? -90 : from
  const a1 = whole ? 270 : to
  const count = whole ? n : n + 1
  const out: Point[] = []
  for (let i = 0; i < count; i++) {
    const t = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180
    out.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry])
  }
  return out
}

// A band along part of an ellipse, turned by rot degrees around its centre.
export function arcBand(
  cx: number,
  cy: number,
  rxo: number,
  ryo: number,
  rxi: number,
  ryi: number,
  from: number,
  to: number,
  n: number,
  rot: number,
): Point[] {
  const ring = [
    ...ngon(0, 0, rxo, ryo, n, from, to),
    ...ngon(0, 0, rxi, ryi, n, from, to).toReversed(),
  ]
  return ring.map(([x, y]) => rotatePoint([cx + x, cy + y], rot, cx, cy))
}

export function square(cx: number, cy: number, s: number, skew = 0): Point[] {
  return [
    [cx - s / 2 + skew, cy - s / 2],
    [cx + s / 2, cy - s / 2 + skew],
    [cx + s / 2 - skew, cy + s / 2],
    [cx - s / 2, cy + s / 2 - skew],
  ]
}

// Mirror across the crab's middle, x = 64.
export function mirror(points: readonly Point[]): Point[] {
  return points.map(([x, y]) => [128 - x, y] as Point).toReversed()
}

export function move(points: readonly Point[], dx: number, dy: number): Point[] {
  return points.map(([x, y]) => [x + dx, y + dy] as Point)
}

// The same polygon with every edge moved outwards by `by`, whichever way it turns.
export function grow(points: readonly Point[], by: number): Point[] {
  const n = points.length
  const area = points.reduce((sum, [x, y], i) => {
    const [u, v] = points[(i + 1) % n]!
    return sum + x * v - u * y
  }, 0)
  const out = area > 0 ? by : -by
  const normal = (a: Point, b: Point): Point => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [(b[1] - a[1]) / len, (a[0] - b[0]) / len]
  }
  return points.map((p, i) => {
    const before = normal(points[(i + n - 1) % n]!, p)
    const after = normal(p, points[(i + 1) % n]!)
    // A sharp corner stops at twice the distance rather than running off as a spike.
    const share = Math.max(0.5, 1 + before[0] * after[0] + before[1] * after[1])
    return [
      p[0] + ((before[0] + after[0]) * out) / share,
      p[1] + ((before[1] + after[1]) * out) / share,
    ]
  })
}

export function rotatePoint([x, y]: Point, deg: number, cx: number, cy: number): Point {
  const k = (deg * Math.PI) / 180
  const dx = x - cx
  const dy = y - cy
  return [cx + dx * Math.cos(k) - dy * Math.sin(k), cy + dx * Math.sin(k) + dy * Math.cos(k)]
}

// Places a scrap drawn in a local frame: scaled, turned, then moved.
export function place(
  points: readonly Point[],
  x: number,
  y: number,
  scale: number,
  deg: number,
): Point[] {
  return points.map((p) => {
    const [rx, ry] = rotatePoint([p[0] * scale, p[1] * scale], deg, 0, 0)
    return [x + rx, y + ry] as Point
  })
}
