// What every suite promises, as checks that return the promises broken. They use no test runner,
// so that a runtime other than Bun, such as Node for SLH-DSA, runs them too.

import { pack, unpack, utf8 } from '../protocol/bytes.ts'
import type { Suite } from './port.ts'

const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((x, i) => x === b[i])

/** The promises of `Suite` that `suite` breaks; empty when it keeps them all. */
export async function brokenPromises(suite: Suite): Promise<string[]> {
  const broken: string[] = []
  const message = utf8('wica: a challenge to sign')
  const pair = await suite.generate()
  const other = await suite.generate()
  if (!pair.ok || !other.ok) return [`generate failed: ${JSON.stringify(pair.ok ? other : pair)}`]
  const { publicKey, privateKey } = pair.value

  const signed = await suite.sign(privateKey, message)
  if (!signed.ok) return [`sign failed: ${signed.failure._tag}`]
  const signature = signed.value
  const verify = async (key: Uint8Array, data: Uint8Array, sig: Uint8Array) => {
    const result = await suite.verify(key, data, sig)
    return result.ok ? result.value : result.failure._tag
  }

  if ((await verify(publicKey, message, signature)) !== true) {
    broken.push('a signature verifies with its own public key')
  }
  if ((await verify(publicKey, utf8('another message'), signature)) !== false) {
    broken.push('a signature does not verify another message')
  }
  if ((await verify(other.value.publicKey, message, signature)) !== false) {
    broken.push('a signature does not verify with another key')
  }
  const otherSigned = await suite.sign(other.value.privateKey, message)
  const halves = unpack(signature, 2)
  const otherHalves = otherSigned.ok ? unpack(otherSigned.value, 2) : null
  if (halves && otherHalves) {
    const [a, b] = halves as [Uint8Array, Uint8Array]
    const [c, d] = otherHalves as [Uint8Array, Uint8Array]
    if ((await verify(publicKey, message, pack(a, d))) !== false) {
      broken.push('a signature whose post-quantum half is wrong does not verify')
    }
    if ((await verify(publicKey, message, pack(c, b))) !== false) {
      broken.push('a signature whose classical half is wrong does not verify')
    }
  } else {
    broken.push('a signature holds two halves')
  }
  if ((await verify(publicKey, message, utf8('garbage'))) !== false) {
    broken.push('a malformed signature is false, not a failure')
  }
  if ((await verify(utf8('garbage'), message, signature)) !== 'KeyMalformed') {
    broken.push('a malformed public key is KeyMalformed')
  }
  const badPrivate = await suite.sign(utf8('garbage'), message)
  if (badPrivate.ok || badPrivate.failure._tag !== 'KeyMalformed') {
    broken.push('a malformed private key is KeyMalformed')
  }

  const offer = await suite.exchange.offer()
  if (!offer.ok) return [...broken, `exchange offer failed: ${offer.failure._tag}`]
  const answer = await suite.exchange.answer(offer.value.offer)
  if (!answer.ok) return [...broken, `exchange answer failed: ${answer.failure._tag}`]
  const accepted = await offer.value.accept(answer.value.answer)
  if (!accepted.ok || !equal(accepted.value, answer.value.secret)) {
    broken.push('both sides of an exchange end with the same secret')
  }
  const second = await suite.exchange.answer(offer.value.offer)
  if (second.ok && equal(second.value.secret, answer.value.secret)) {
    broken.push('two answers to one offer give different secrets')
  }
  const badAnswer = await offer.value.accept(utf8('garbage'))
  if (badAnswer.ok) broken.push('a malformed answer is refused')
  return broken
}
