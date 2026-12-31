import type { ClientFailure, Session, WicaClient } from '@workers-intelligence-commons/wica-client'
import { useSyncExternalStore } from 'react'
import { useWicaClient } from './context.ts'

export type SessionState =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly session: Session }
  | { readonly state: 'failed'; readonly failure: ClientFailure }

type SessionStore = {
  readonly subscribe: (listener: () => void) => () => void
  readonly getSnapshot: () => SessionState
}

const LOADING: SessionState = { state: 'loading' }

/**
 * Who the client acts as, asked once and held for every component: a component that appears while
 * Wica is out of reach still knows whose rooms it shows. An answer that did not arrive is asked
 * again as soon as Wica answers. Until then, the person is the one Wica named last on this device
 * (ADR 0105).
 */
function sessionStore(client: WicaClient): SessionStore {
  let state: SessionState = LOADING
  let asked = false
  let unreached = false
  const listeners = new Set<() => void>()
  const ask = async () => {
    asked = true
    const result = await client.session()
    unreached = !result.ok && result.failure._tag === 'NetworkFailed'
    const kept = (client.kept?.read('session') ?? null) as Session | null
    if (result.ok) {
      const { value } = result
      // What Wica said of someone else is not this person's.
      if (kept?.personId !== value.personId) client.kept?.write('account', null)
      client.kept?.write('session', value.kind === 'person' ? value : null)
    } else if (result.failure._tag === 'Unauthenticated') {
      client.kept?.write('session', null)
      client.kept?.write('account', null)
    }
    state = result.ok
      ? { state: 'ready', session: result.value }
      : unreached && kept !== null
        ? { state: 'ready', session: kept }
        : { state: 'failed', failure: result.failure }
    for (const listener of listeners) listener()
  }
  client.connection.subscribe(() => {
    if (unreached && client.connection.status() === 'ok') void ask()
  })
  return {
    subscribe(listener) {
      listeners.add(listener)
      if (!asked) void ask()
      return () => void listeners.delete(listener)
    },
    getSnapshot: () => state,
  }
}

const stores = new WeakMap<WicaClient, SessionStore>()

const storeOf = (client: WicaClient): SessionStore => {
  const found = stores.get(client)
  if (found) return found
  const made = sessionStore(client)
  stores.set(client, made)
  return made
}

/** Who the interface acts as, asked once per client. */
export function useSession(): SessionState {
  const store = storeOf(useWicaClient())
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}
