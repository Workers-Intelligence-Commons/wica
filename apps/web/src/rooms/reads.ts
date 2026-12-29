// What a room offers a person who may only read it (the wica-interface skill, "Roles"): a Viewer of
// an organization reads what was made for it, and Wica would refuse everything else, so the room
// does not offer it and says why in one sentence.

import type { ChannelRow } from '@workers-intelligence-commons/wica-client'
import { useAccount } from '@workers-intelligence-commons/wica-react'
import { useMemo } from 'react'
import { say } from '../language/i18n.ts'
import { useRooms } from '../people/people.ts'

/** What the room says where its composer would be, when the person only reads it. */
export const onlyReadsWords = (organizationName: string, room: string): string =>
  say('rooms:onlyReads', { organization: organizationName, room })

/** Who answers in a room of an organization that the person only reads. */
export const adminOf = (organizationName: string): string =>
  say('rooms:adminOf', { organization: organizationName })

/** The organizations the person may only read, as a Viewer of each. */
export function useReadOnlyOrganizations(): ReadonlySet<string> {
  const account = useAccount()
  return useMemo(
    () =>
      new Set(
        account.state === 'ready'
          ? account.value.organizations.filter((o) => o.role === 'viewer').map((o) => o.id)
          : [],
      ),
    [account],
  )
}

/**
 * The channels the person may open, as what waits there is for them: Wicamarades held in a channel the person
 * only reads wait for an admin, so that channel is not held for the person.
 */
export function useChannelsForMe(): readonly ChannelRow[] {
  const { channels } = useRooms()
  const reading = useReadOnlyOrganizations()
  return useMemo(
    () =>
      channels.map((channel) =>
        channel.held && channel.organizationId !== null && reading.has(channel.organizationId)
          ? { ...channel, held: false }
          : channel,
      ),
    [channels, reading],
  )
}

/**
 * The organization whose role makes the person only read the room made for `organizationId`, or
 * `null` when they may write in it.
 */
export function useOnlyReadsFor(organizationId: string | null): { readonly name: string } | null {
  const account = useAccount()
  if (organizationId === null || account.state !== 'ready') return null
  const found = account.value.organizations.find((o) => o.id === organizationId)
  return found?.role === 'viewer' ? { name: found.name } : null
}
