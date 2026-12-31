// What a username is (ADR 0085): its letters, what makes two of them the same, and the ones Wica
// proposes from a name.

export const USERNAME_MIN = 2
export const USERNAME_MAX = 30

const SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** Names a stranger could take to speak as Wica itself. */
const KEPT = [
  'wica',
  'wicamarade',
  'admin',
  'administrator',
  'support',
  'help',
  'security',
  'guest',
]

/**
 * What two usernames share when the eye takes one for the other: `0` and `o`, `1`, `i` and `l`, `rn`
 * and `m`, `vv` and `w`, and the hyphens.
 */
export const keyOf = (username: string): string =>
  username
    .replaceAll('-', '')
    .replaceAll('0', 'o')
    .replaceAll(/[1i]/gu, 'l')
    .replaceAll('rn', 'm')
    .replaceAll('vv', 'w')

const RESERVED: ReadonlySet<string> = new Set(KEPT.map(keyOf))

/** `text` as a username is written: small letters without accents, and hyphens between words. */
export const slug = (text: string): string =>
  text
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '')

/** The username someone typed, with or without its `@`; `null` when it can be nobody's. */
export function readUsername(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/^@/u, '').toLowerCase()
  return name.length >= USERNAME_MIN && name.length <= USERNAME_MAX && SHAPE.test(name)
    ? name
    : null
}

/** Whether someone may take the username, if nobody has it. */
export const mayTake = (username: string): boolean => !RESERVED.has(keyOf(username))

/**
 * The usernames to try for someone called `name`, the plainest first: their first name, their whole
 * name, then those with a number. A name with no letter Wica can write gives `someone`.
 */
export function* proposals(name: string): Generator<string> {
  const whole = slug(name)
    .slice(0, USERNAME_MAX - 5)
    .replace(/-$/u, '')
  const first = whole.split('-')[0] ?? ''
  const bases = [...new Set([first, whole])].filter(
    (it) => it.length >= USERNAME_MIN && mayTake(it),
  )
  yield* bases
  const base = bases[0] ?? 'someone'
  for (let n = 2; n < 100; n++) yield `${base}-${n}`
  for (;;) yield `${base}-${crypto.getRandomValues(new Uint32Array(1))[0]! % 100_000}`
}
