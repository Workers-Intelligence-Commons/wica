// The interface's addresses. Wica serves its own routes under /api, /auth, /oauth, /machines,
// /agents and /mcp, and sends the interface the pages it names: `/`, `/sign-in`, `/pair`,
// `/oauth/consent` and `/reset-password`. The interface's other pages take paths Wica does not
// use.

import { useEffect, useState } from 'react'

export const SETTINGS_SECTIONS = [
  'account',
  'connectors',
  'machines',
  'notifications',
  'permissions',
  'contributor',
  'organizations',
] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export type Route =
  | { readonly page: 'home' }
  | { readonly page: 'sign-in'; readonly error: string | null }
  /** The choice of a new password, with the token of the link Wica emailed. */
  | { readonly page: 'reset-password'; readonly token: string }
  | { readonly page: 'agent'; readonly agentId: string }
  /** A conversation without agent: a new one, or the one named. */
  | { readonly page: 'thread'; readonly threadId: string | null }
  | { readonly page: 'settings'; readonly section: SettingsSection }
  /** What the person deleted, for 30 days (ADR 0027). */
  | { readonly page: 'trash' }
  /** The approval of a machine's pairing, with the code the machine shows. */
  | { readonly page: 'pair'; readonly code: string }
  /** The approval of an application that asks to act for the person. */
  | { readonly page: 'consent'; readonly requestId: string }
  | { readonly page: 'not-found' }

const isSection = (value: string): value is SettingsSection =>
  (SETTINGS_SECTIONS as readonly string[]).includes(value)

/** The page an address names. */
export function parseRoute(pathname: string, search: string): Route {
  const query = new URLSearchParams(search)
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const [first, second, ...rest] = parts
  if (rest.length > 0) return { page: 'not-found' }
  if (first === undefined) return { page: 'home' }
  if (first === 'sign-in' && second === undefined)
    return { page: 'sign-in', error: query.get('error') }
  if (first === 'reset-password' && second === undefined) {
    // A link that no longer works comes back with an error instead of a token.
    const token = query.get('token')
    return token === null
      ? { page: 'sign-in', error: query.get('error') }
      : { page: 'reset-password', token }
  }
  if (first === 'a' && second !== undefined) return { page: 'agent', agentId: second }
  if (first === 'thread' && second === undefined) return { page: 'thread', threadId: null }
  if (first === 't' && second !== undefined) return { page: 'thread', threadId: second }
  if (first === 'trash' && second === undefined) return { page: 'trash' }
  if (first === 'settings') {
    if (second === undefined) return { page: 'settings', section: 'account' }
    if (isSection(second)) return { page: 'settings', section: second }
  }
  if (first === 'pair' && second === undefined)
    return { page: 'pair', code: query.get('code') ?? '' }
  if (first === 'oauth' && second === 'consent')
    return { page: 'consent', requestId: query.get('request') ?? '' }
  return { page: 'not-found' }
}

/** The address of a page; `parseRoute` reads it back as the same page. */
export function pathOf(route: Route): string {
  const segment = encodeURIComponent
  switch (route.page) {
    case 'home':
    case 'not-found':
      return '/'
    case 'sign-in':
      return route.error === null ? '/sign-in' : `/sign-in?error=${segment(route.error)}`
    case 'reset-password':
      return `/reset-password?token=${segment(route.token)}`
    case 'agent':
      return `/a/${segment(route.agentId)}`
    case 'thread':
      return route.threadId === null ? '/thread' : `/t/${segment(route.threadId)}`
    case 'settings':
      return `/settings/${route.section}`
    case 'trash':
      return '/trash'
    case 'pair':
      return `/pair?code=${segment(route.code)}`
    case 'consent':
      return `/oauth/consent?request=${segment(route.requestId)}`
  }
}

const listeners = new Set<() => void>()
const current = () => parseRoute(location.pathname, location.search)

/** Goes to a page of the interface, in the browser's history. */
export function navigate(route: Route, options: { readonly replace?: boolean } = {}) {
  const path = pathOf(route)
  if (options.replace) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
  for (const listener of listeners) listener()
}

/** The page the browser shows now, kept current as the person moves through the history. */
export function useRoute(): Route {
  const [route, setRoute] = useState(current)
  useEffect(() => {
    const update = () => setRoute(current())
    listeners.add(update)
    addEventListener('popstate', update)
    return () => {
      listeners.delete(update)
      removeEventListener('popstate', update)
    }
  }, [])
  return route
}
