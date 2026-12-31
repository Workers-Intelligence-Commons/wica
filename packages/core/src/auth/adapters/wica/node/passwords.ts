import { scrypt, timingSafeEqual } from 'node:crypto'
import type { PasswordHasher } from '../../../port.ts'
import { hex } from '../../../tokens.ts'

// Password hashes with scrypt, as `scrypt$N$r$p$salt$hash`, with the salt as the text it is and the
// hash in hexadecimal. The cost is one OWASP gives as enough, in 32 MB, which a Worker has.

const COST = { n: 2 ** 14, r: 16, p: 3 } as const
const LENGTH = 64

const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)))

type Hashed = { readonly p: number; readonly salt: string; readonly key: Uint8Array }

const bytesOf = (text: string) =>
  Uint8Array.from(text.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16))

/** The parts of a hash, or `null` when it is none that this file reads. */
function read(hash: string): Hashed | null {
  const [kind, n, r, p, salt, key] = hash.split('$')
  if (kind !== 'scrypt' || Number(n) !== COST.n || Number(r) !== COST.r || !salt || !key)
    return null
  const passes = Number(p)
  return passes >= 1 && passes <= COST.p ? { p: passes, salt, key: bytesOf(key) } : null
}

const derive = (password: string, salt: string, p: number): Promise<Uint8Array> =>
  new Promise((resolve, reject) =>
    scrypt(
      password.normalize('NFKC'),
      salt,
      LENGTH,
      { N: COST.n, r: COST.r, p, maxmem: 256 * COST.n * COST.r },
      (failure, key) => (failure ? reject(failure) : resolve(key)),
    ),
  )

/** A salt no password has, for an address that has none. */
const NOBODY = newSalt()

export const scryptPasswords: PasswordHasher = {
  async hash(password, beside = []) {
    // Those of one address share a salt, so that checking them takes the same time as checking one.
    const shared = beside.map(read).find((it) => it?.p === COST.p)?.salt
    const salt = shared ?? newSalt()
    const key = await derive(password, salt, COST.p)
    return ['scrypt', COST.n, COST.r, COST.p, salt, hex(key)].join('$')
  },

  async verify(password, hashes) {
    const parts = hashes.map(read)
    const made = new Map<string, Uint8Array>()
    for (const part of parts) {
      if (part === null || made.has(`${part.p} ${part.salt}`)) continue
      made.set(`${part.p} ${part.salt}`, await derive(password, part.salt, part.p))
      // A cheaper hash, from an earlier Wica, takes as long as the others.
      if (part.p < COST.p) await derive(password, NOBODY, COST.p - part.p)
    }
    // Two people who type one address share a salt, unless one of them had it from before: so
    // every check takes as long as one of two salts, and says nothing of how many there are.
    for (let i = made.size; i < 2; i++) await derive(password, NOBODY, COST.p)
    return parts.map((part) => {
      const key = part && made.get(`${part.p} ${part.salt}`)
      return key ? key.length === part.key.length && timingSafeEqual(key, part.key) : false
    })
  },

  outdated: (hash) => read(hash)?.p !== COST.p,
}
