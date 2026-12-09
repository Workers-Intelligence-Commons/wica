// The interface's addresses. Wica serves its own routes under /api, /auth, /oauth, /machines,
// /agents and /mcp, and sends the interface the pages it names: `/`, `/sign-in`, `/sign-in/code`,
// `/pair`, `/oauth/consent` and `/reset-password`. The interface's other pages take paths Wica does not
// use.

import { useEffect, useState } from 'react'

/** The sections of the person's own settings, under "You" (ADR 0026). */
export const YOUR_SECTIONS = [
  'profile',
  'appearance',
  'sign-in',
  'models',
  'connectors',
  'skills',
  'machines',
  'notifications',
  'tool-approvals',
  'api-keys',
  'data',
  'commons',
] as const
/** The sections of an organization's settings, which the person's role in it filters. */
export const ORGANIZATION_SECTIONS = [
  'members',
  'connectors',
  'skills',
  'models',
  'usage-limits',
  'tool-approvals',
] as const
/** The sections of this Wica's settings, for its administrators. */
export const WICA_SECTIONS = [
  'accounts',
  'organizations',
  'models',
  'connectors',
  'skills',
  'usage-limits',
  'tool-approvals',
] as const

export type YourSection = (typeof YOUR_SECTIONS)[number]
export type OrganizationSection = (typeof ORGANIZATION_SECTIONS)[number]
export type WicaSection = (typeof WICA_SECTIONS)[number]

/** A section of the settings, in the group of who it acts for. */
export type SettingsPlace =
  | { readonly group: 'you'; readonly section: YourSection }
  | {
      readonly group: 'organization'
      readonly organizationId: string
      readonly section: OrganizationSection
    }
  | { readonly group: 'wica'; readonly section: WicaSection }

const among = <S extends string>(sections: readonly S[], value: string | undefined): S | null =>
  value !== undefined && (sections as readonly string[]).includes(value) ? (value as S) : null

/** The section the parts of an address after `/settings` name, or `null` for none. */
function placeOf(parts: readonly string[]): SettingsPlace | null {
  const [first, second, third, ...rest] = parts
  if (rest.length > 0) return null
  if (first === undefined) return { group: 'you', section: 'profile' }
  if (first === 'organizations' && second !== undefined) {
    const section = third === undefined ? 'members' : among(ORGANIZATION_SECTIONS, third)
    return section === null ? null : { group: 'organization', organizationId: second, section }
  }
  if (first === 'wica' && third === undefined) {
    const section = second === undefined ? 'accounts' : among(WICA_SECTIONS, second)
    return section === null ? null : { group: 'wica', section }
  }
  if (second !== undefined) return null
  const section = among(YOUR_SECTIONS, first)
  return section === null ? null : { group: 'you', section }
}

/** The address of a section of the settings. */
export function settingsPath(place: SettingsPlace): string {
  switch (place.group) {
    case 'you':
      return `/settings/${place.section}`
    case 'organization':
      return `/settings/organizations/${encodeURIComponent(place.organizationId)}/${place.section}`
    case 'wica':
      return `/settings/wica/${place.section}`
  }
}

export type Route =
  | { readonly page: 'home' }
  | { readonly page: 'sign-in'; readonly error: string | null }
  /** The choice of a new password, with the token of the link Wica emailed. */
  | { readonly page: 'reset-password'; readonly token: string }
  | { readonly page: 'agent'; readonly agentId: string }
  /** A conversation, with an agent or none: a new one, or the one named (ADR 0023). */
  | { readonly page: 'conversation'; readonly conversationId: string | null }
  /**
   * `menu`: the address named no section, so a narrow screen shows the list of sections, and a
   * wide one shows `place` beside it.
   */
  | { readonly page: 'settings'; readonly place: SettingsPlace; readonly menu?: true }
  /** What the person deleted, for 30 days (ADR 0027). */
  | { readonly page: 'trash' }
  /** The approval of a machine's pairing, with the code the machine shows. */
  | { readonly page: 'pair'; readonly code: string }
  /** The approval of an application that asks to act for the person. */
  | { readonly page: 'consent'; readonly requestId: string }
  /**
   * The code a program that cannot receive it, such as the command line over SSH, asks the
   * person to paste, or why there is none.
   */
  | { readonly page: 'sign-in-code'; readonly code: string | null; readonly error: string | null }
  | { readonly page: 'not-found' }

/** The page an address names. */
export function parseRoute(pathname: string, search: string): Route {
  const query = new URLSearchParams(search)
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const [first, second, ...rest] = parts
  if (first === 'settings') {
    const place = placeOf(parts.slice(1))
    if (place === null) return { page: 'not-found' }
    return parts.length === 1
      ? { page: 'settings', place, menu: true }
      : { page: 'settings', place }
  }
  if (rest.length > 0) return { page: 'not-found' }
  if (first === undefined) return { page: 'home' }
  if (first === 'sign-in' && second === undefined)
    return { page: 'sign-in', error: query.get('error') }
  if (first === 'sign-in' && second === 'code')
    return { page: 'sign-in-code', code: query.get('code'), error: query.get('error') }
  if (first === 'reset-password' && second === undefined) {
    // A link that no longer works comes back with an error instead of a token.
    const token = query.get('token')
    return token === null
      ? { page: 'sign-in', error: query.get('error') }
      : { page: 'reset-password', token }
  }
  if (first === 'a' && second !== undefined) return { page: 'agent', agentId: second }
  if (first === 'new' && second === undefined) return { page: 'conversation', conversationId: null }
  if (first === 'c' && second !== undefined) return { page: 'conversation', conversationId: second }
  if (first === 'trash' && second === undefined) return { page: 'trash' }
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
    case 'conversation':
      return route.conversationId === null ? '/new' : `/c/${segment(route.conversationId)}`
    case 'settings':
      return route.menu ? '/settings' : settingsPath(route.place)
    case 'trash':
      return '/trash'
    case 'pair':
      return `/pair?code=${segment(route.code)}`
    case 'consent':
      return `/oauth/consent?request=${segment(route.requestId)}`
    case 'sign-in-code': {
      const query = new URLSearchParams()
      if (route.code !== null) query.set('code', route.code)
      if (route.error !== null) query.set('error', route.error)
      const search = query.toString()
      return search === '' ? '/sign-in/code' : `/sign-in/code?${search}`
    }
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
