// What each crab wears (ADR 0108), wherever it shows, and what a room holds. The person's own
// Wicamarades say it in their list, those shared with them in what others share, and those only met,
// such as in a channel, among the people around.

import type { AgentRow } from '@workers-intelligence-commons/wica-client'
import {
  type CrabWears,
  FIRST_LOOK,
  type LookView,
} from '@workers-intelligence-commons/wica-client/api'
import { PALETTES, partsWorn } from '@workers-intelligence-commons/wica-crab'
import { createContext, type ReactNode, useCallback, useContext, useMemo } from 'react'
import { usePeople, useRooms } from '../people/people.ts'

const LooksContext = createContext<ReadonlyMap<string, CrabWears>>(new Map())

export function LooksProvider(props: { readonly children: ReactNode }) {
  const { agents } = useRooms()
  const { met } = usePeople()
  const worn = useMemo(
    () =>
      new Map([
        ...[...met.values()].flatMap(({ id, wears }) => (wears ? [[id, wears] as const] : [])),
        ...agents.map(({ id, look }) => [id, look?.wears ?? {}] as const),
      ]),
    [agents, met],
  )
  return <LooksContext.Provider value={worn}>{props.children}</LooksContext.Provider>
}

const AS_DRAWN: CrabWears = {}

/** What someone chose for this crab; nothing for one its identifier draws whole. */
export const useWears = (id: string | null): CrabWears => {
  const worn = useContext(LooksContext)
  return (id === null ? undefined : worn.get(id)) ?? AS_DRAWN
}

/** Gives the ink of a Wicamarade's door and wall: the ink of its crab's shell. */
export function useInks(): (id: string) => 'red' | 'ochre' {
  const worn = useContext(LooksContext)
  return useCallback((id) => PALETTES[partsWorn(id, worn.get(id)).palette]!.shell, [worn])
}

/** What a Wicamarade's crab wears and what its room holds, as they are now. */
export const lookIn = (agents: readonly AgentRow[], id: string): LookView =>
  agents.find((agent) => agent.id === id)?.look ?? FIRST_LOOK
