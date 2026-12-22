// What a room offers a person who may only read it (the wica-interface skill, "Roles"): a Viewer of
// an organization reads what was made for it, and Wica would refuse everything else, so the room
// does not offer it and says why in one sentence.

import { useAccount } from '@workers-intelligence-commons/wica-react'

/** What the room says where its composer would be, when the person only reads it. */
export const onlyReadsWords = (organizationName: string, room: string) =>
  `Your role in ${organizationName} lets you read ${room}. An admin of it can change your role.`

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
