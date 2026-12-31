// The organization the person is in: the sidebar and the hall show its rooms. `null` is the
// person alone. The rail changes it, and entering a room of another organization moves the person
// there; this browser keeps the last one.

import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'

const KEY = 'wica:organization'

/** The organization this browser kept, which setup reads before the frame shows. */
export const keptOrganization = (): string | null =>
  typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY) || null

/** Keeps the organization the person goes on in, such as the one setup worked for. */
export function keepOrganization(id: string | null) {
  if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, id ?? '')
}

type Place = { readonly current: string | null; readonly set: (id: string | null) => void }

const OrganizationContext = createContext<Place>({ current: null, set: () => {} })

export function OrganizationProvider(props: { readonly children: ReactNode }) {
  const [current, setCurrent] = useState(keptOrganization)
  const value = useMemo<Place>(
    () => ({
      current,
      set: (id) => {
        keepOrganization(id)
        setCurrent(id)
      },
    }),
    [current],
  )
  return <OrganizationContext value={value}>{props.children}</OrganizationContext>
}

export const useOrganizationPlace = () => useContext(OrganizationContext)

/** The short name of an organization on the rail: the initials of its first two words. */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/u).filter(Boolean)
  const letters =
    words.length > 1 ? words.slice(0, 2).map((w) => w[0]) : [...(words[0] ?? '?')].slice(0, 2)
  return letters.join('').toLocaleUpperCase()
}

/** Whether a row belongs to the organization: `null` for the person's own rows. */
export const inOrganization = (
  row: { readonly organizationId: string | null },
  organizationId: string | null,
) => (row.organizationId ?? null) === organizationId
