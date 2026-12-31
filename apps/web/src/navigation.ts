// The interface's addresses (ADR 0041). The files of `src/app` are its pages, which Expo Router
// matches against the address; `routeOf` reads the page they matched as a `Route`, and `pathOf`
// writes a `Route` back as its address. A room's address starts with the id of its owner, the
// person or the organization: `/<owner>/<agent>` for a Wicamarade, and
// `/<owner>/c/<conversation>` for a quick question. A person's page is `/@<username>`. Wica serves its own routes under the first
// segments `fixedFirstSegments` names, and sends the interface the pages it names: `/`,
// `/new-wicamarade`,
// `/sign-in`, `/sign-in/code`, `/sign-in/model`, `/pair`, `/oauth/consent`, `/open`, `/copy`, `/contacts`,
// `/spending` and `/enter`.

import { fixedFirstSegments } from '@workers-intelligence-commons/wica-client/api'
import { createContext, useContext } from 'react'

declare const process: { readonly env: Readonly<Record<string, string | undefined>> }

/**
 * The path the interface is served under, such as `/space` on the official instance, or `''` at
 * the root (ADR 0041). Expo writes it into the build from `experiments.baseUrl`, which
 * `app.config.ts` takes from `WICA_BASE_PATH`; Expo Router adds it to the addresses it moves to and
 * takes it off the addresses it reads.
 */
export const basePath = (): string => process.env.EXPO_BASE_URL ?? ''

/** The sections of the person's own settings, under "You" (ADR 0026). */
export const YOUR_SECTIONS = [
  'profile',
  'appearance',
  'sign-in',
  'wicamarades',
  'models',
  'connectors',
  'skills',
  'machines',
  'notifications',
  'permissions',
  'programs',
  'known',
  'data',
] as const
/** The sections of an organization's settings, which the person's role in it filters. */
export const ORGANIZATION_SECTIONS = [
  'members',
  'connectors',
  'skills',
  'models',
  'usage-limits',
  'permissions',
] as const
/** The sections of this Wica's settings, for its administrators. */
export const WICA_SECTIONS = [
  'accounts',
  'sign-in',
  'organizations',
  'models',
  'connectors',
  'skills',
  'usage-limits',
  'permissions',
  'email',
  'search',
  'files',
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
  // The keys had a page of their own, whose earlier address leads where they are now.
  const section = among(YOUR_SECTIONS, first === 'api-keys' ? 'programs' : first)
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

/** What the address of the reopened conversation with the house crab has after `/settings`. */
const HOUSE_CRAB_PLACE = 'house-crab'

export type Route =
  | { readonly page: 'home' }
  | { readonly page: 'sign-in'; readonly error: string | null }
  /** What a link Wica gave opens; what proves it follows the `#`, which no server receives. */
  | { readonly page: 'enter' }
  /** What the link of a room opens, for anyone (ADR 0087); its secret follows the `#` too. */
  | { readonly page: 'link' }
  /** What the link that gives a copy of a Wicamarade opens, for anyone (ADR 0109). */
  | { readonly page: 'copy' }
  /** Someone, by their username: what is shared both ways and the channels in common (ADR 0085). */
  | { readonly page: 'person'; readonly username: string }
  /** The person's contacts, and who asks to be one. */
  | { readonly page: 'contacts' }
  /**
   * What was spent: on the person's own keys, or with `of` on those of an organization or of this
   * Wica (`wica`); with `bank`, one bank of theirs.
   */
  | { readonly page: 'spending'; readonly of: string | null; readonly bank: string | null }
  /**
   * The room of a Wicamarade. `ownerId`: the owner its address named, absent when the
   * address named none, as the earlier `/a/<agent>` did.
   */
  | { readonly page: 'agent'; readonly agentId: string; readonly ownerId?: string }
  /**
   * A conversation, with an agent or none: a new one, or the one named (ADR 0023). `ownerId` as for
   * an agent; for a new one, the space it starts in.
   */
  | {
      readonly page: 'conversation'
      readonly conversationId: string | null
      readonly ownerId?: string
    }
  /**
   * The conversation in which the person makes a new Wicamarade (ADR 0074): the one named, or the
   * one they left unfinished.
   */
  | { readonly page: 'new-wicamarade'; readonly conversationId: string | null }
  /**
   * `menu`: the address named no section, so a narrow screen shows the list of sections, and a
   * wide one shows `place` beside it.
   */
  | {
      readonly page: 'settings'
      readonly place: SettingsPlace
      readonly menu?: true
      /** The Wicamarade the section opens on, in the section of the person's Wicamarades. */
      readonly agentId?: string
      /** The skill whose waiting text shows there, with `agentId` (ADR 0082). */
      readonly skillId?: string
    }
  /**
   * The conversation with the house crab, reopened from the settings once setup ended, full screen
   * as setup is.
   */
  | { readonly page: 'house' }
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
  /**
   * Where a model provider sends the browser back after a sign-in, with the sign-in's state, which
   * alone finds how it ended.
   */
  | { readonly page: 'model-sign-in'; readonly state: string }
  | { readonly page: 'not-found' }

/** Whether the page is a conversation in a room: it takes the whole screen of a phone. */
export const isTalk = (route: Route) =>
  route.page === 'agent' || route.page === 'conversation' || route.page === 'new-wicamarade'

/** Whether `id` can be the owner an address starts with, rather than a fixed page of Wica. */
export const isOwnerId = (id: string) => !(fixedFirstSegments as readonly string[]).includes(id)

/** The parameters Expo Router gives a page: those of its path, then those of the query. */
export type RouteParams = Readonly<Record<string, string | readonly string[] | undefined>>

/**
 * The page that Expo Router matched: `segments` are its file's path under `src/app`, as
 * `useSegments` gives them, and `params` the parameters of the address.
 */
export function routeOf(segments: readonly string[], params: RouteParams): Route {
  const one = (name: string) => {
    const value = params[name]
    return typeof value === 'string' ? value : null
  }
  const owner = one('owner')
  const owned = owner !== null && isOwnerId(owner) ? { ownerId: owner } : null
  switch (segments.join('/')) {
    case '':
      return { page: 'home' }
    case 'sign-in':
      return { page: 'sign-in', error: one('error') }
    case 'sign-in/code':
      return { page: 'sign-in-code', code: one('code'), error: one('error') }
    case 'sign-in/model':
      return { page: 'model-sign-in', state: one('state') ?? '' }
    case 'enter':
      return { page: 'enter' }
    case 'open':
      return { page: 'link' }
    case 'copy':
      return { page: 'copy' }
    case 'contacts':
      return { page: 'contacts' }
    case 'spending':
      return { page: 'spending', of: one('of') || null, bank: one('bank') || null }
    case '[owner]':
      return owner !== null && /^@./u.test(owner)
        ? { page: 'person', username: owner.slice(1).toLowerCase() }
        : { page: 'not-found' }
    case '[owner]/[agent]': {
      const agentId = one('agent')
      // `c` starts the address of a quick question, and is no agent's id.
      return owned && agentId !== null && agentId !== 'c'
        ? { page: 'agent', agentId, ...owned }
        : { page: 'not-found' }
    }
    case '[owner]/c/[conversation]': {
      const conversationId = one('conversation')
      return owned && conversationId !== null
        ? { page: 'conversation', conversationId, ...owned }
        : { page: 'not-found' }
    }
    case '[owner]/new':
      return owned
        ? { page: 'conversation', conversationId: null, ...owned }
        : { page: 'not-found' }
    // The earlier addresses, which name no owner: the page shows, and its address becomes the new
    // one once the owner is known (see `useCanonicalAddress`).
    case 'a/[agent]': {
      const agentId = one('agent')
      return agentId === null ? { page: 'not-found' } : { page: 'agent', agentId }
    }
    case 'c/[conversation]': {
      const conversationId = one('conversation')
      return conversationId === null
        ? { page: 'not-found' }
        : { page: 'conversation', conversationId }
    }
    case 'new':
      return { page: 'conversation', conversationId: null }
    case 'new-wicamarade':
      return { page: 'new-wicamarade', conversationId: one('of') }
    case 'settings':
      return { page: 'settings', place: { group: 'you', section: 'profile' }, menu: true }
    case 'settings/[...place]': {
      const parts = params['place']
      if ([parts].flat().join('/') === HOUSE_CRAB_PLACE) return { page: 'house' }
      const place = placeOf(typeof parts === 'string' ? [parts] : (parts ?? []))
      if (place === null) return { page: 'not-found' }
      const agentId = one('of')
      const skillId = one('skill')
      if (!agentId) return { page: 'settings', place }
      return { page: 'settings', place, agentId, ...(skillId ? { skillId } : {}) }
    }
    case 'trash':
      return { page: 'trash' }
    case 'pair':
      return { page: 'pair', code: one('code') ?? '' }
    case 'oauth/consent':
      return { page: 'consent', requestId: one('request') ?? '' }
    default:
      return { page: 'not-found' }
  }
}

/**
 * What an address needs that a `Route` may not carry: the owner of each room the person sees, and
 * the space they are in, the owner of a room they start now. The frame fills it as the lists of
 * rooms load (see `useAddressBook`).
 */
const book = { owners: new Map<string, string>(), space: null as string | null }

/** Keeps the owner of each room of `rooms`: its organization, or `self` for the person's own. */
export function learnOwners(
  rooms: Iterable<{ readonly id: string; readonly organizationId: string | null }>,
  self: string,
) {
  for (const room of rooms) book.owners.set(room.id, room.organizationId ?? self)
}

/** Keeps the space the person is in, whose id a room started now takes in its address. */
export function enterSpace(owner: string | null) {
  book.space = owner
}

/** Forgets every owner and the space, as a test that starts afresh needs. */
export function forgetOwners() {
  book.owners.clear()
  book.space = null
}

/**
 * The owner of the room `id` for its address: the one its list names, else the one `named`, else the
 * space the person is in. `null` when none is known.
 */
const ownerFor = (id: string | null, named: string | undefined) =>
  (id === null ? undefined : book.owners.get(id)) ?? named ?? book.space

/**
 * The address of a page, under the interface's base path; `routeOf` reads it back as the same
 * page. A room whose owner nothing names yet takes its earlier address, which leads to the new one
 * once the owner is known.
 */
export function pathOf(route: Route): string {
  const path = pathAtRoot(route)
  return basePath() === '' ? path : path === '/' ? basePath() : `${basePath()}${path}`
}

function pathAtRoot(route: Route): string {
  const segment = encodeURIComponent
  switch (route.page) {
    case 'home':
    case 'not-found':
      return '/'
    case 'sign-in':
      return route.error === null ? '/sign-in' : `/sign-in?error=${segment(route.error)}`
    case 'enter':
      return '/enter'
    case 'link':
      return '/open'
    case 'copy':
      return '/copy'
    case 'contacts':
      return '/contacts'
    case 'spending':
      return route.bank !== null
        ? `/spending?bank=${segment(route.bank)}`
        : route.of !== null
          ? `/spending?of=${segment(route.of)}`
          : '/spending'
    case 'person':
      return `/@${segment(route.username)}`
    case 'agent': {
      const owner = ownerFor(route.agentId, route.ownerId)
      return owner === null
        ? `/a/${segment(route.agentId)}`
        : `/${segment(owner)}/${segment(route.agentId)}`
    }
    case 'conversation': {
      const owner = ownerFor(route.conversationId, route.ownerId)
      if (route.conversationId === null) return owner === null ? '/new' : `/${segment(owner)}/new`
      return owner === null
        ? `/c/${segment(route.conversationId)}`
        : `/${segment(owner)}/c/${segment(route.conversationId)}`
    }
    case 'new-wicamarade':
      return route.conversationId === null
        ? '/new-wicamarade'
        : `/new-wicamarade?of=${segment(route.conversationId)}`
    case 'settings':
      if (route.menu) return '/settings'
      return `${settingsPath(route.place)}${route.agentId ? `?of=${segment(route.agentId)}${route.skillId ? `&skill=${segment(route.skillId)}` : ''}` : ''}`
    case 'house':
      return `/settings/${HOUSE_CRAB_PLACE}`
    case 'trash':
      return '/trash'
    case 'pair':
      return `/pair?code=${segment(route.code)}`
    case 'consent':
      return `/oauth/consent?request=${segment(route.requestId)}`
    case 'model-sign-in':
      return `/sign-in/model?state=${segment(route.state)}`
    case 'sign-in-code': {
      const query = new URLSearchParams()
      if (route.code !== null) query.set('code', route.code)
      if (route.error !== null) query.set('error', route.error)
      const search = query.toString()
      return search === '' ? '/sign-in/code' : `/sign-in/code?${search}`
    }
  }
}

/** Moves the browser to `path`, in its history or in place of the page shown. */
export type Go = (path: string, replace: boolean) => void

/** Expo Router's moves, once its root layout gave them (see `src/app/_layout.tsx`). */
let go: Go = (path, replace) => {
  if (replace) history.replaceState(null, '', path)
  else history.pushState(null, '', path)
}

/** Makes `navigate` move through `moves`: the root layout gives Expo Router's. */
export function moveWith(moves: Go) {
  go = moves
}

/** Goes to `path`, an address of the interface, in the browser's history. */
export function goTo(path: string, options: { readonly replace?: boolean } = {}) {
  go(path, options.replace === true)
}

/** Goes to a page of the interface, in the browser's history. */
export function navigate(route: Route, options: { readonly replace?: boolean } = {}) {
  goTo(pathOf(route), options)
}

/** The page shown, as the root layout read it from Expo Router. */
export const RouteContext = createContext<Route>({ page: 'home' })

/**
 * The path of the page shown, without the base path. The browser's own address follows it a moment
 * later, so `location` still names the page before while a page is first drawn.
 */
export const PathContext = createContext('/')

/** The page the browser shows now, kept current as the person moves through the history. */
export const useRoute = (): Route => useContext(RouteContext)
