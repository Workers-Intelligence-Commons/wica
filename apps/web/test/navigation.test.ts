// The interface's addresses: each page reads back from its own address, and the pages Wica
// sends a browser to land where Wica expects.

import { expect, test } from 'bun:test'
import { interfacePages as pages } from '@workers-intelligence-commons/wica-client/api'
import { continueAddress } from '@workers-intelligence-commons/wica-guest-chat'
import {
  ORGANIZATION_SECTIONS,
  parseRoute,
  pathOf,
  type Route,
  WICA_SECTIONS,
  YOUR_SECTIONS,
} from '../src/navigation.ts'

const read = (path: string) => {
  const url = new URL(path, 'http://wica.test')
  return parseRoute(url.pathname, url.search)
}

/** Identifiers as they may come: plain, with spaces, slashes, question marks and accents. */
function* identifiers() {
  yield 'id1'
  yield 'a b'
  yield 'a/b?c=d&e#f'
  yield 'élan%20'
  for (let i = 0; i < 50; i++)
    yield Array.from({ length: 1 + (i % 12) }, (_, j) =>
      String.fromCodePoint(32 + ((i * 31 + j * 17) % 600)),
    ).join('')
}

test('every page reads back from its address', () => {
  const routes: Route[] = [
    { page: 'home' },
    { page: 'sign-in', error: null },
    { page: 'conversation', conversationId: null },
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
      { page: 'agent', agentId: id },
      { page: 'conversation', conversationId: id },
      { page: 'pair', code: id },
      { page: 'consent', requestId: id },
      { page: 'sign-in-code', code: id, error: null },
      { page: 'sign-in-code', code: null, error: id },
      { page: 'sign-in', error: id },
      { page: 'reset-password', token: id },
      ...ORGANIZATION_SECTIONS.map((section) => ({
        page: 'settings' as const,
        place: { group: 'organization' as const, organizationId: id, section },
      })),
    )
  for (const route of routes) expect(read(pathOf(route))).toEqual(route)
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
  ])
    expect(read(path)).toEqual({ page: 'not-found' })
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
    expect(parseRoute(address.pathname, address.search)).toEqual({
      page: 'conversation',
      conversationId: id,
    })
    expect(address.hash).toBe('#guest=g1.s3cret')
  }
  const fresh = new URL(continueAddress('https://wica.test', key, undefined))
  expect(parseRoute(fresh.pathname, fresh.search)).toEqual({ page: 'home' })
})
