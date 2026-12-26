// What the addresses of rooms need from the lists (ADR 0041): the owner of each room, which its
// address starts with, and the space the person is in. A room shown at an address that names no
// owner, as the earlier `/a/<agent>`, `/c/<conversation>` and `/new` did, or another owner than its
// own, takes its own address in place of the one shown, as soon as its owner is known.

import {
  useAgents,
  useChannels,
  useConversations,
  useSession,
} from '@workers-intelligence-commons/wica-react'
import { useContext, useEffect } from 'react'
import {
  basePath,
  enterSpace,
  goTo,
  learnOwners,
  PathContext,
  pathOf,
  type Route,
} from '../navigation.ts'

/** The path of `path`, decoded, to compare two ways of writing the same address. */
const pathPart = (path: string) => {
  const bare = path.split(/[?#]/u)[0] ?? ''
  try {
    return decodeURIComponent(bare)
  } catch {
    return bare
  }
}

/**
 * Keeps the owners of the rooms the person sees, and the space they are in, for the addresses the
 * page draws; `self` owns the rooms of no organization, `null` until it is known. It runs as the
 * page draws, before the links of the page take their addresses.
 */
export function useAddressBook(route: Route, self: string | null, organizationId: string | null) {
  const { agents } = useAgents()
  const { channels } = useChannels()
  const { conversations } = useConversations()
  if (self !== null) {
    learnOwners([...agents, ...channels, ...conversations], self)
    enterSpace(organizationId ?? self)
  }
  const shown = `${basePath()}${useContext(PathContext)}`
  const own =
    route.page === 'agent' ||
    route.page === 'conversation' ||
    (route.page === 'settings' && route.menu === undefined && route.place.group === 'you')
      ? pathOf(route)
      : null
  useEffect(() => {
    // The page shown, and not `location`, which may still name the page the person left: a
    // replacement asked for nothing would land after they went back, over the page they went to.
    if (own === null || pathPart(own) === pathPart(shown)) return
    // The query and the fragment stay, such as a guest key handed in a link; the conversation that
    // made a new Wicamarade does not, once the page left it for the room.
    const query = new URLSearchParams(location.search)
    query.delete('of')
    const search = query.size === 0 ? '' : `?${query}`
    goTo(`${own.split('?')[0]}${search}${location.hash}`, { replace: true })
  }, [own, shown])
}

/** The address book of a guest, whose conversations their guest's id owns. */
export function GuestAddresses(props: { readonly route: Route }) {
  const session = useSession()
  const self =
    session.state === 'ready' && session.session.kind === 'guest' ? session.session.guestId : null
  useAddressBook(props.route, self, null)
  return null
}
