// The accounts that guests ask for (ADR 0096), kept current while the page is in sight, since no
// stream says that a stranger asked or that an administrator answered: every request that waits, for
// the administrators, and where their own stands, for a guest.

import type {
  AccountRequestsView,
  OwnAccountRequestView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Resource, useAccount, useResource } from '@workers-intelligence-commons/wica-react'
import { createContext, createElement, type ReactNode, useContext, useEffect } from 'react'

export type AccountRequest = AccountRequestsView['requests'][number]

const NONE: AccountRequestsView = { requests: [] }
const EVERY_MS = 20_000
/** A guest waits in front of the answer. */
const OWN_EVERY_MS = 10_000

/** Reads it again every `ms`, and when the person comes back to the page. */
function useAgain(reload: () => Promise<void>, ms: number, reads: boolean) {
  useEffect(() => {
    if (!reads) return
    const again = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    const timer = setInterval(again, ms)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [reload, ms, reads])
}

type Requests = {
  readonly requests: readonly AccountRequest[]
  readonly reload: () => Promise<void>
}
const RequestsContext = createContext<Requests>({ requests: [], reload: async () => {} })

/** The guests who wait for an account; nobody for whoever does not administer this Wica. */
export const useAccountRequests = (): Requests => useContext(RequestsContext)

export function AccountRequestsProvider(props: { readonly children?: ReactNode }) {
  const account = useAccount()
  const administers = account.state === 'ready' && account.value.administrator
  const read = useResource(
    async (client) =>
      administers ? client.accountRequests() : ({ ok: true, value: NONE } as const),
    String(administers),
    'account-requests',
  )
  const { reload } = read
  useAgain(reload, EVERY_MS, administers)
  const requests = read.state === 'ready' ? read.value.requests : NONE.requests
  return createElement(RequestsContext.Provider, { value: { requests, reload } }, props.children)
}

/** Where the guest stands with the account they may ask for. */
export function useOwnAccountRequest(): Resource<OwnAccountRequestView> {
  const own = useResource((client) => client.ownAccountRequest(), undefined, 'own-account-request')
  useAgain(own.reload, OWN_EVERY_MS, true)
  return own
}
