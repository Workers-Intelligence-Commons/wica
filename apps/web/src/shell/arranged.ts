// How the sidebar arranges the rooms the person arranged (ADR 0057): favorites at the top, then
// each folder by its name, then the others; what is hidden is apart, counted, with how many of
// those wait for the person.

import type { AgentRow, ChannelRow } from '@workers-intelligence-commons/wica-client'
import { say } from '../language/i18n.ts'

/** A room of the list: a Wicamarade's or a channel's. */
export type Listed =
  | { readonly kind: 'agent'; readonly row: AgentRow }
  | { readonly kind: 'channel'; readonly row: ChannelRow }

export type ArrangedList = {
  readonly favorites: readonly Listed[]
  /** Each folder with its rooms, folders by name. */
  readonly folders: readonly (readonly [string, readonly Listed[]])[]
  readonly rest: readonly Listed[]
  readonly hidden: readonly Listed[]
  /** How many hidden rooms wait for the person. */
  readonly hiddenWaiting: number
}

/** The rooms as the sidebar lists them; `waits` says whether a room waits for the person; a channel whose Wicamarades wait to go on does too. */
export function arrangedList(
  rooms: readonly Listed[],
  waits: (id: string) => boolean,
): ArrangedList {
  const shown = rooms.filter(({ row }) => row.hidden !== true)
  const hidden = rooms.filter(({ row }) => row.hidden === true)
  const favorites = shown.filter(({ row }) => row.favorite === true)
  const others = shown.filter(({ row }) => row.favorite !== true)
  const named = new Map<string, Listed[]>()
  for (const room of others) {
    const folder = room.row.folder
    if (!folder) continue
    named.set(folder, [...(named.get(folder) ?? []), room])
  }
  const waiting = (room: Listed) => waits(room.row.id) || (room.kind === 'channel' && room.row.held)
  return {
    favorites,
    folders: [...named.entries()].toSorted(([a], [b]) => a.localeCompare(b)),
    rest: others.filter(({ row }) => !row.folder),
    hidden,
    hiddenWaiting: hidden.filter(waiting).length,
  }
}

/** The words of the row that shows the hidden rooms. */
export function hiddenWords(count: number, waiting: number): string {
  const hidden = say('shell:hiddenCount', { count })
  return waiting === 0 ? hidden : say('shell:hiddenWaiting', { hidden, count: waiting })
}

/** The folders the person's list holds for `organizationId`, by name: those a room can go into. */
export function foldersOf(
  rooms: readonly {
    readonly folder?: string | null
    readonly organizationId: string | null
  }[],
  organizationId: string | null,
): string[] {
  const names = rooms
    .filter((room) => (room.organizationId ?? null) === organizationId && room.folder)
    .map((room) => room.folder as string)
  return [...new Set(names)].toSorted((a, b) => a.localeCompare(b))
}
