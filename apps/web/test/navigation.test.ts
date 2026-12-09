// The interface's addresses (ADR 0041): each page reads back from its own address through Expo
// Router's matching of the files of `src/app`, the earlier addresses lead to the new ones, no owner
// can take a fixed segment, and the pages Wica sends a browser to land where Wica expects.

import { afterEach, expect, test } from 'bun:test'
import {
  fixedFirstSegments,
  interfacePages as pages,
  interfacePagesAt,
} from '@workers-intelligence-commons/wica-client/api'
import { continueAddress } from '@workers-intelligence-commons/wica-guest-chat'
import {
  enterSpace,
  forgetOwners,
  learnOwners,
  ORGANIZATION_SECTIONS,
  pathOf,
  type Route,
  WICA_SECTIONS,
  YOUR_SECTIONS,
} from '../src/navigation.ts'
import { read, routeFiles } from './routes.ts'

afterEach(() => {
  forgetOwners()
  delete process.env['EXPO_BASE_URL']
})

/** Identifiers as they may come: plain, with spaces, slashes, question marks and accents. */
function* identifiers() {
  yield 'id1'
  yield 'a b'
  yield 'a/b?c=d&e#f'
  yield 'élan%20'
  for (let i = 0; i < 50; i++)
    yield Array.from({ length: 1 + (i % 12) }, (_, j) =>
      String.fromCodePoint(33 + ((i * 31 + j * 17) % 600)),
    ).join('')
}

const OWNER = '6f1c3a52-0f0e-4d55-9a6b-2d1c7e9b8a10'

test('every page reads back from its address', () => {
  const routes: Route[] = [
    { page: 'home' },
    { page: 'sign-in', error: null },
    { page: 'conversation', conversationId: null, ownerId: OWNER },
    { page: 'trash' },
    ...YOUR_SECTIONS.map((section) => ({
      page: 'settings' as const,
      place: { group: 'you' as const, section },
    })),
    ...WICA_SECTIONS.map((section) => ({
      page: 'settings' as const,
      place: { group: 'wica' as const, section },
    })),
  ]
  for (const id of identifiers())
    routes.push(
      { page: 'agent', agentId: id, ownerId: OWNER },
      { page: 'conversation', conversationId: id, ownerId: OWNER },
      { page: 'pair', code: id },
      { page: 'consent', requestId: id },
      { page: 'sign-in-code', code: id, error: null },
      { page: 'sign-in-code', code: null, error: id },
      { page: 'sign-in', error: id },
      { page: 'reset-password', token: id },
    )
  // An organization's id has no slash, which Expo Router reads as a new segment of Settings.
  for (const id of [...identifiers()].filter((one) => !one.includes('/')))
    routes.push(
      ...ORGANIZATION_SECTIONS.map((section) => ({
        page: 'settings' as const,
        place: { group: 'organization' as const, organizationId: id, section },
      })),
    )
  for (const route of routes) expect(read(pathOf(route))).toEqual(route)
})

test("a room's address starts with its owner: the person, or the organization", () => {
  learnOwners(
    [
      { id: 'papers', organizationId: null },
      { id: 'budget', organizationId: 'acme' },
    ],
    'ada',
  )
  expect(pathOf({ page: 'agent', agentId: 'papers' })).toBe('/ada/papers')
  expect(pathOf({ page: 'agent', agentId: 'budget' })).toBe('/acme/budget')
  expect(pathOf({ page: 'conversation', conversationId: 'papers' })).toBe('/ada/c/papers')
  // The owner the lists know wins over the one an address named.
  expect(pathOf({ page: 'agent', agentId: 'budget', ownerId: 'ada' })).toBe('/acme/budget')
  expect(read('/acme/budget')).toEqual({ page: 'agent', agentId: 'budget', ownerId: 'acme' })
  expect(read('/ada/c/q1')).toEqual({ page: 'conversation', conversationId: 'q1', ownerId: 'ada' })
  expect(read('/acme/new')).toEqual({ page: 'conversation', conversationId: null, ownerId: 'acme' })
})

test('the earlier addresses show their page, which then takes its new address', () => {
  // Before the owner is known, the page shows at the address it came from.
  expect(read('/a/papers')).toEqual({ page: 'agent', agentId: 'papers' })
  expect(read('/c/q1')).toEqual({ page: 'conversation', conversationId: 'q1' })
  expect(read('/new')).toEqual({ page: 'conversation', conversationId: null })
  expect(pathOf(read('/a/papers'))).toBe('/a/papers')
  expect(pathOf(read('/new'))).toBe('/new')
  // Once the lists name the owners, each one's own address differs, and the page moves there.
  learnOwners([{ id: 'papers', organizationId: null }], 'ada')
  learnOwners([{ id: 'q1', organizationId: 'acme' }], 'ada')
  enterSpace('acme')
  expect(pathOf(read('/a/papers'))).toBe('/ada/papers')
  expect(pathOf(read('/c/q1'))).toBe('/acme/c/q1')
  expect(pathOf(read('/new'))).toBe('/acme/new')
  // A room started now, which no list names yet, takes the space the person is in.
  expect(pathOf({ page: 'conversation', conversationId: 'fresh' })).toBe('/acme/c/fresh')
})

test('an address of no page is not found', () => {
  for (const path of [
    '/a',
    '/a/b/c',
    '/settings/nothing',
    '/settings/organizations',
    '/settings/organizations/acme/nothing',
    '/settings/wica/nothing',
    '/settings/profile/more',
    '/agents/x',
    '/c',
    '/new/x',
    '/oauth/x',
    '/ada/c',
    '/ada/papers/more',
  ])
    expect(read(path)).toEqual({ page: 'not-found' })
})

test('no owner takes a fixed first segment, and every fixed page has one', () => {
  const room = '0b9e4c1a-7d6f-4e2b-8a3c-5f1d2e3c4b5a'
  for (const segment of fixedFirstSegments)
    for (const path of [`/${segment}/${room}`, `/${segment}/c/${room}`, `/${segment}/new`])
      expect(read(path)).not.toMatchObject({ ownerId: segment })
  // Each file of a fixed page starts with a segment of the list, and every other file with the
  // owner, so a page added without its segment in the list fails here.
  const firsts = routeFiles
    .map((file) => file.split('/')[0] ?? '')
    .filter((first) => !['_layout', 'index', '+not-found', '[owner]'].includes(first))
  expect(
    firsts.filter((first) => !(fixedFirstSegments as readonly string[]).includes(first)),
  ).toEqual([])
})

test('the pages Wica names are the ones it sends a browser to', () => {
  // The pages Wica names from the client package, with the query it gives each one.
  expect(read(pages.home)).toEqual({ page: 'home' })
  expect(read(`${pages.signIn}?error=AccessDenied`)).toEqual({
    page: 'sign-in',
    error: 'AccessDenied',
  })
  expect(read(`${pages.consent}?request=r1`)).toEqual({ page: 'consent', requestId: 'r1' })
  expect(read(`${pages.pair}?code=ABCD-1234`)).toEqual({ page: 'pair', code: 'ABCD-1234' })
  // The command line's sign-in without a browser comes back with the code, and the state Wica adds.
  expect(read(`${pages.signInCode}?code=wica_code&state=s1&iss=x`)).toEqual({
    page: 'sign-in-code',
    code: 'wica_code',
    error: null,
  })
  const connectors: Route = { page: 'settings', place: { group: 'you', section: 'connectors' } }
  expect(read(`${pages.connectors}?connected=c1`)).toEqual(connectors)
  expect(read(`${pages.connectors}?error=SignInFailed`)).toEqual(connectors)
  const notifications: Route = {
    page: 'settings',
    place: { group: 'you', section: 'notifications' },
  }
  expect(read(`${pages.notifications}?confirmed=email`)).toEqual(notifications)
  expect(read(`${pages.notifications}?error=UnknownConfirmation`)).toEqual(notifications)
  // Better Auth's links: the reset of a password, or the sign-in page when a link no longer works.
  expect(read('/reset-password?token=t1')).toEqual({ page: 'reset-password', token: 't1' })
  expect(read('/reset-password?error=INVALID_TOKEN')).toEqual({
    page: 'sign-in',
    error: 'INVALID_TOKEN',
  })
  expect(read('/sign-in?error=EXPIRED_TOKEN')).toEqual({ page: 'sign-in', error: 'EXPIRED_TOKEN' })
})

test('under a base path, every address holds it, and reads back without it', () => {
  process.env['EXPO_BASE_URL'] = '/space'
  learnOwners([{ id: 'papers', organizationId: null }], 'ada')
  expect(pathOf({ page: 'home' })).toBe('/space')
  expect(pathOf({ page: 'agent', agentId: 'papers' })).toBe('/space/ada/papers')
  expect(pathOf({ page: 'settings', place: { group: 'you', section: 'models' } })).toBe(
    '/space/settings/models',
  )
  for (const route of [
    { page: 'home' },
    { page: 'agent', agentId: 'papers', ownerId: 'ada' },
    { page: 'trash' },
    { page: 'pair', code: 'ABCD' },
  ] satisfies Route[])
    expect(read(pathOf(route))).toEqual(route)
  // Wica sends a browser to the same pages at the interface's address.
  const at = interfacePagesAt('https://wica.app/space')
  expect(at.pair).toBe('https://wica.app/space/pair')
  expect(at.home).toBe('https://wica.app/space/')
  expect(read(new URL(`${at.consent}?request=r1`).pathname + '?request=r1')).toEqual({
    page: 'consent',
    requestId: 'r1',
  })
  expect(interfacePagesAt('')).toEqual(pages)
})

test("the settings open on a group's first section when the address names none", () => {
  expect(read('/settings')).toEqual({
    page: 'settings',
    place: { group: 'you', section: 'profile' },
    menu: true,
  })
  expect(read('/settings/wica')).toEqual({
    page: 'settings',
    place: { group: 'wica', section: 'accounts' },
  })
  expect(read('/settings/organizations/acme')).toEqual({
    page: 'settings',
    place: { group: 'organization', organizationId: 'acme', section: 'members' },
  })
})

test("the guest chat of another site sends the visitor to their conversation's page", () => {
  const key = { id: 'g1', secret: 's3cret' }
  for (const id of ['abc', 'a b/c?é']) {
    const address = new URL(continueAddress('https://wica.test', key, id))
    expect(read(`${address.pathname}${address.search}`)).toEqual({
      page: 'conversation',
      conversationId: id,
    })
    expect(address.hash).toBe('#guest=g1.s3cret')
  }
  const fresh = new URL(continueAddress('https://wica.test', key, undefined))
  expect(read(`${fresh.pathname}${fresh.search}`)).toEqual({ page: 'home' })
})
