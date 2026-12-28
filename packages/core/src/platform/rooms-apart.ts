// Where each room is when the agents of each person live apart, as on Cloudflare: a request that
// names a room someone shares goes to where that room lives, which decides who may do what there
// (ADR 0082). Only the addresses of requests are read here, never their rights.

import {
  conversationStream,
  journalOf,
  shelfStream,
} from '@workers-intelligence-commons/wica-client/protocol'
import { eq, inArray } from 'drizzle-orm'
import { rooms } from '../agents/adapters/sqlite/schema.ts'
import type { AccessStore } from '../authz/port.ts'
import { files } from '../files/adapters/sqlite/schema.ts'
import type { OrgStore } from '../orgs/port.ts'
import { shelfFolders } from '../shelf/adapters/sqlite/schema.ts'
import { fail, ok, type Result } from '../result.ts'
import { chunks, type SqliteDatabase } from '../storage.ts'

/** The most names one address may hold; the rest of a longer one names no room. */
const NAMES_MAX = 12

/** The room a stream is of, or the text itself. */
function roomOfStream(text: string): string {
  const conversation = conversationStream('')
  const shelf = shelfStream('')
  if (text.startsWith(conversation))
    return journalOf(text.slice(conversation.length)).conversationId
  return text.startsWith(shelf) ? text.slice(shelf.length) : text
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** The path of a note that the request names, in its address or in its body. */
async function notePath(request: Request, url: URL): Promise<string> {
  if (!url.pathname.startsWith('/api/notes')) return ''
  if (request.method === 'GET') return url.searchParams.get('path') ?? ''
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null)
  const path = isRecord(body) ? (body.path ?? body.from) : null
  return typeof path === 'string' ? path : ''
}

/** A part of an address as it was before it was put there. */
function decoded(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** Everything the request may name: each part of its address, and of the note it is about. */
async function namesIn(request: Request): Promise<readonly string[]> {
  const url = new URL(request.url)
  const parts = [
    ...url.pathname.split('/').map(decoded),
    ...(await notePath(request, url)).split('/'),
  ]
  return [...new Set(parts.filter((part) => part !== '').map(roomOfStream))].slice(0, NAMES_MAX)
}

/** Whose the room, or the folder of a shelf, `id` is; `null` for none. */
export async function ownerOfRoom(
  db: SqliteDatabase,
  id: string,
): Promise<
  Result<string | null, { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }>
> {
  try {
    const [room] = await db.select({ person: rooms.personId }).from(rooms).where(eq(rooms.id, id))
    if (room) return ok(room.person)
    const [folder] = await db
      .select({ person: rooms.personId })
      .from(shelfFolders)
      .innerJoin(rooms, eq(rooms.id, shelfFolders.roomId))
      .where(eq(shelfFolders.id, id))
    return ok(folder?.person ?? null)
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

export type RoomsApart = {
  /**
   * Whose agents to ask for what the request of `personId` names, one after the other until one
   * knows it: the owner of the room it names, else the person, then those who share with them.
   */
  readonly holders: (request: Request, personId: string) => Promise<readonly string[]>
}

export function roomsApart(
  db: SqliteDatabase,
  ports: {
    readonly access: Pick<AccessStore, 'sharedWith'>
    readonly orgs: Pick<OrgStore, 'viewer'>
  },
): RoomsApart {
  const ownersOf = async (ids: readonly string[]): Promise<string[]> => {
    const found = new Set<string>()
    for (const some of chunks(ids)) {
      const named = [...some]
      const rows = await Promise.all([
        db.select({ person: rooms.personId }).from(rooms).where(inArray(rooms.id, named)),
        db
          .select({ person: rooms.personId })
          .from(shelfFolders)
          .innerJoin(rooms, eq(rooms.id, shelfFolders.roomId))
          .where(inArray(shelfFolders.id, named)),
        db
          .select({ person: rooms.personId })
          .from(files)
          .innerJoin(rooms, eq(rooms.id, files.conversationId))
          .where(inArray(files.id, named)),
      ])
      for (const { person } of rows.flat()) if (person !== null) found.add(person)
    }
    return [...found]
  }

  /** Those who share a room or a folder with the person. */
  const sharers = async (personId: string): Promise<readonly string[]> => {
    const viewer = await ports.orgs.viewer(personId)
    if (!viewer.ok) return []
    const shared = await ports.access.sharedWith({
      personId,
      organizationIds: [...viewer.value.organizations.keys()],
    })
    if (!shared.ok) return []
    const ids = shared.value
      .filter(({ kind }) => kind === 'agent' || kind === 'channel' || kind === 'folder')
      .map(({ id }) => id)
    return ids.length === 0 ? [] : ownersOf(ids)
  }

  return {
    async holders(request, personId) {
      const named = await ownersOf(await namesIn(request))
      const [other] = named.filter((owner) => owner !== personId)
      if (other !== undefined) return [other]
      // A thing of a shelf is known only where its room lives, so its address names no room.
      if (named.length > 0 || !new URL(request.url).pathname.startsWith('/api/shelf/'))
        return [personId]
      const others = await sharers(personId)
      return [personId, ...others.filter((owner) => owner !== personId)]
    },
  }
}
