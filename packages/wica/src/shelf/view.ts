// A thing of the shelf as everyone outside reads it, in the shelf's stream and in the services.

import type { ThingView, ThingWriter } from '@workers-intelligence-commons/wica-client/api'
import type { Json } from '../sync/port.ts'
import type { Thing, Writer } from './port.ts'

/** The changes a shelf's stream keeps, behind which a reader reloads it whole. */
export const STREAM_KEPT = 200

export const writerOf = (by: Writer): ThingWriter => {
  const at = by.indexOf(':')
  return { kind: by.slice(0, at) as ThingWriter['kind'], id: by.slice(at + 1) }
}

export const viewOf = (thing: Thing): ThingView => ({
  id: thing.id,
  room: thing.room,
  kind: thing.kind,
  name: thing.name,
  folder: thing.folder,
  source: thing.source,
  version: thing.version,
  by: writerOf(thing.by),
  excerpt: thing.excerpt,
  file:
    thing.fileId === null
      ? null
      : {
          id: thing.fileId,
          mediaType: thing.mediaType ?? 'application/octet-stream',
          size: thing.size ?? 0,
        },
  createdAt: thing.createdAt.toISOString(),
  updatedAt: thing.updatedAt.toISOString(),
  takenAt: thing.takenAt?.toISOString() ?? null,
})

export const entryOf = (thing: Thing) => ({
  key: thing.id,
  value: viewOf(thing) as unknown as Json,
})
