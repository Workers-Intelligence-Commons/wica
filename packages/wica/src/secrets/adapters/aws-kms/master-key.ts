import { fail, ok } from '../../../result.ts'
import { fromBase64, toBase64 } from '../../envelope.ts'
import type { MasterKey } from '../../port.ts'

/** An answer of the KMS that is not a success, with the exception name AWS gives it. */
class KmsError extends Error {
  readonly type: string
  constructor(status: number, type: string, message: string) {
    super(`AWS KMS answered ${status} ${type}: ${message}`)
    this.type = type
  }
}

// Exceptions that say the wrapped key itself is wrong, not that KMS is out of reach.
const rejected = new Set(['InvalidCiphertextException', 'IncorrectKeyException'])

/**
 * The master key held by AWS KMS: KMS encrypts and decrypts the data keys, and the key never
 * leaves it. `fetch` signs each request (Signature Version 4) for the region of `endpoint`, such
 * as `https://kms.eu-west-3.amazonaws.com`. A key rotated inside KMS keeps its `keyId`, and KMS
 * still decrypts what its older versions encrypted.
 */
export function awsKmsMasterKey(options: {
  readonly endpoint: string
  readonly keyId: string
  readonly fetch: typeof fetch
}): MasterKey {
  const call = async (target: 'Encrypt' | 'Decrypt', body: object) => {
    const response = await options.fetch(options.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': `TrentService.${target}`,
      },
      body: JSON.stringify(body),
    })
    const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>
    if (!response.ok) {
      // AWS names the exception in a field called `__type`, sometimes behind a namespace and `#`.
      const named = answer['__type']
      const type = typeof named === 'string' ? (named.split('#').pop() ?? named) : 'UnknownError'
      throw new KmsError(response.status, type, String(answer.message ?? answer.Message ?? ''))
    }
    return answer
  }
  return {
    async currentId() {
      return ok(options.keyId)
    },
    async wrap(dataKey) {
      try {
        const answer = await call('Encrypt', { KeyId: options.keyId, Plaintext: toBase64(dataKey) })
        if (typeof answer.CiphertextBlob !== 'string') throw new Error('no CiphertextBlob')
        return ok({ masterKeyId: options.keyId, wrapped: answer.CiphertextBlob })
      } catch (cause) {
        return fail({ _tag: 'MasterKeyUnavailable', cause })
      }
    },
    async unwrap({ masterKeyId, wrapped }) {
      try {
        const answer = await call('Decrypt', { KeyId: masterKeyId, CiphertextBlob: wrapped })
        if (typeof answer.Plaintext !== 'string') throw new Error('no Plaintext')
        return ok(fromBase64(answer.Plaintext))
      } catch (cause) {
        if (cause instanceof KmsError && rejected.has(cause.type)) {
          return fail({ _tag: 'WrappedKeyRejected', cause })
        }
        return fail({ _tag: 'MasterKeyUnavailable', cause })
      }
    },
  }
}
