// What Wica uses of Node's crypto, which Node, Bun and Workers all have: a Worker is checked without
// the types of Node.
declare module 'node:crypto' {
  export function scrypt(
    password: string,
    salt: string,
    length: number,
    options: {
      readonly N: number
      readonly r: number
      readonly p: number
      readonly maxmem: number
    },
    done: (failure: Error | null, key: Uint8Array) => void,
  ): void
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean
}
