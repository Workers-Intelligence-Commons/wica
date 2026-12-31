// Which Wicamarades go ahead without asking (ADR 0084), whose crabs wear a bandana wherever they
// show. It is read with the list of Wicamarades: as the page opens, when the person comes back to
// it, and once they changed a permission here.

import { useAgents, useResource } from '@workers-intelligence-commons/wica-react'
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'

type Yolo = { readonly ids: ReadonlySet<string>; readonly reload: () => void }

const YoloContext = createContext<Yolo>({ ids: new Set(), reload: () => {} })

export function YoloProvider(props: { readonly children: ReactNode }) {
  const { agents: rows } = useAgents()
  const listed = useResource((client) => client.listAgents(), rows.map(({ id }) => id).join())
  const { reload } = listed
  useEffect(() => {
    const read = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [reload])
  const agents = listed.state === 'ready' ? listed.value.agents : null
  const value = useMemo(
    () => ({
      ids: new Set((agents ?? []).filter(({ yolo }) => yolo).map(({ id }) => id)),
      reload: () => void reload(),
    }),
    [agents, reload],
  )
  return <YoloContext.Provider value={value}>{props.children}</YoloContext.Provider>
}

/** Whether this Wicamarade goes ahead without asking. */
export const useYolo = (id: string | null): boolean => {
  const { ids } = useContext(YoloContext)
  return id !== null && ids.has(id)
}

/** Reads again which ones do, after a permission changed. */
export const useYoloReload = (): (() => void) => useContext(YoloContext).reload
