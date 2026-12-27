// The folder of the files as the server starts: one it cannot write in stops the start (ADR 0072).

import * as fs from 'node:fs/promises'
import {
  checkObjects,
  folderObjects,
  type ObjectStore,
} from '@workers-intelligence-commons/wica-core/platform/files'

/** The store of the files in `folder`, once it has kept, given back and removed a small object. */
export async function openFolder(folder: string): Promise<ObjectStore> {
  const objects = folderObjects({ folder, fs })
  const checked = await checkObjects(objects)
  if (checked.ok) return objects
  const { cause } = checked.failure
  throw new Error(
    `Wica cannot start: it cannot keep files in ${folder} (${cause instanceof Error ? cause.message : String(cause)}). Mount a volume there that the user of Wica may write in.`,
    { cause },
  )
}
