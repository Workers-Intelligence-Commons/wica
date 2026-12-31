// Which passwords a person may choose: as NIST SP 800-63B-4 and OWASP ask of a password that is the
// only proof, at least 15 characters, of any kind, and none of those everybody thinks of.

export const PASSWORD_LENGTH = { min: 15, max: 128 } as const

export type PasswordProblem = 'TooShort' | 'TooLong' | 'TooCommon'

/** Passwords and sentences of 15 characters or more that are among the first to be tried. */
const COMMON = [
  'correcthorsebatterystaple',
  'passwordpassword',
  'iloveyouforever',
  'letmeinletmein',
  'trustno1trustno1',
  'administrator',
  'changemechangeme',
  'thisismypassword',
  'mypasswordis',
  'motdepasse',
  'monmotdepasse',
  'azertyuiopqsdfghjklm',
  'qwertyuiopasdfghjklzxcvbnm',
  'qwertzuiopasdfghjklyxcvbnm',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik',
  'zaq12wsxcde34rfvbgt56yhn',
  '01234567890123456789',
  '98765432109876543210',
  'abcdefghijklmnopqrstuvwxyz',
]

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[\s._-]+/gu, '')

/** The piece that `text` repeats, such as `abc` of `abcabcab`, or `text` when it repeats none. */
function repeated(text: string): string {
  for (let size = 1; size <= text.length / 2; size++) {
    const piece = text.slice(0, size)
    if (piece.repeat(Math.ceil(text.length / size)).slice(0, text.length) === text) return piece
  }
  return text
}

const lengthOf = (password: string) => [...password.normalize('NFKC')].length

/** Whether `password` is as long as one that may be chosen. */
export const isLong = (password: string): boolean => lengthOf(password) >= PASSWORD_LENGTH.min

/** Why `password` cannot be chosen, or `null`; `about` holds what others know of the person. */
export function passwordProblem(
  password: string,
  about: readonly string[],
): PasswordProblem | null {
  const length = lengthOf(password)
  if (length < PASSWORD_LENGTH.min) return 'TooShort'
  if (length > PASSWORD_LENGTH.max) return 'TooLong'
  // Digits around a word everybody thinks of do not make it another one.
  const text = plain(password)
  const core = repeated(text.replaceAll(/^[\d!?]+|[\d!?]+$/gu, '') || text)
  const known = [...about.flatMap((it) => [it, it.split('@')[0] ?? '']), 'wica', 'password']
    .map(plain)
    .filter((it) => it !== '')
  if (known.includes(core) || new Set(text).size < 5) return 'TooCommon'
  return COMMON.some(
    (common) =>
      common.includes(core) || (repeated(text) !== text && common.includes(repeated(text))),
  )
    ? 'TooCommon'
    : null
}
