import type { Known } from '../secrets/port.ts'
import type { Bytes, StoredFile } from './port.ts'

/** The bytes of `file` as they leave Wica: one that a call returned loses the secrets of `known`. */
export function shownBytes(
  file: Pick<StoredFile, 'origin'>,
  bytes: Bytes,
  known: Known,
): { readonly body: Bytes; readonly whole: boolean } {
  const hiding = file.origin === 'call' ? known.stream() : null
  return hiding === null
    ? { body: bytes, whole: true }
    : { body: bytes.pipeThrough(hiding), whole: false }
}
