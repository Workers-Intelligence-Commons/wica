// The store of the files as the server starts: one that does not answer stops the start (ADR 0072).

import * as fs from 'node:fs/promises'
import {
  checkObjects,
  folderObjects,
  type ObjectStore,
  s3Objects,
} from '@workers-intelligence-commons/wica-core/platform/files'
import type { FilesPlace } from '@workers-intelligence-commons/wica-core/platform/settings'

/** How long the store may stay silent as the server starts, which someone may be watching. */
const START_MS = 10_000

/** The reason under a failure of `fetch`, whose own message only says that it failed. */
function reasonOf(cause: unknown): string {
  if (!(cause instanceof Error)) return String(cause)
  const { cause: under } = cause
  if (!(under instanceof Error)) return cause.message
  const { code } = under as { code?: unknown }
  return under.message || (typeof code === 'string' ? code : cause.message)
}

/** The store at `place`, once it has kept, given back and removed a small object. */
export async function openObjects(place: FilesPlace, startMs = START_MS): Promise<ObjectStore> {
  const opened = (more: { readonly answerMs?: number }) =>
    place.kind === 's3'
      ? s3Objects({ ...place, ...more })
      : folderObjects({ folder: place.folder, fs })
  const checked = await checkObjects(opened({ answerMs: startMs }))
  if (checked.ok) return opened({})
  const what =
    place.kind === 's3'
      ? `the bucket ${place.bucket} at WICA_S3_ENDPOINT, ${place.endpoint}`
      : `the folder ${place.folder} of WICA_FILES_FOLDER`
  const { cause } = checked.failure
  throw new Error(`Wica cannot keep files in ${what}: ${reasonOf(cause)}`, { cause })
}
