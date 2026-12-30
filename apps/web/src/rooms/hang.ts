// Hangs an image of the person's computer on the wall of a room (ADR 0108).

import type { WicaClient } from '@workers-intelligence-commons/wica-client'

/** The last image of this page that did not hang: Wica may have kept its file all the same. */
let unsure: { readonly image: string; readonly upload: string } | null = null

/** The same image chosen again after it did not hang is the same file for Wica. */
export async function hangImage(client: WicaClient, room: string, image: File) {
  const chosen = JSON.stringify([room, image.name, image.type, image.size, image.lastModified])
  const upload = unsure?.image === chosen ? unsure.upload : crypto.randomUUID()
  unsure = { image: chosen, upload }
  const added = await client.addFile(room, image.name, image, upload)
  if (!added.ok) return added
  const hung = await client.hangPicture(room, { file: added.value.id })
  // An image that does not hang stays nowhere.
  if (!hung.ok) await client.removeFile(added.value.id)
  else if (unsure?.upload === upload) unsure = null
  return hung
}
