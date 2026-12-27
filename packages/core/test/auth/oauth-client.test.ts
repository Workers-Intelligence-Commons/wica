import { describe, expect, test } from 'bun:test'
import {
  appleSignIn,
  githubSignIn,
  googleSignIn,
  microsoftSignIn,
  oidcSignIn,
} from '../../src/auth/adapters/oauth-client/presets.ts'
import { type SignInDriver, signInMethodConformance } from '../../src/auth/conformance.ts'
import type { SignInMethod } from '../../src/auth/port.ts'
import { fakeProvider, fetchFrom, type Who } from './fake-provider.ts'
import { browserOf, WICA, type Site, testWica } from './harness.ts'

/** Runs a redirect sign-in of `who`: Wica's start, the provider, back to Wica. */
async function redirectSignIn(
  browser: ReturnType<typeof browserOf>,
  method: SignInMethod,
  who: Who,
): Promise<Response> {
  const start = await browser.fetch(new Request(`${WICA}/auth/methods/${method.id}/start`))
  const authorize = new URL(start.headers.get('location') ?? '')
  authorize.searchParams.set('who', who)
  return browser.follow(new Request(authorize))
}

/** A conformance setup for a method built on a fake provider at `hosts`. */
function setup(
  hosts: readonly string[],
  issuer: string,
  build: (fetch: typeof globalThis.fetch) => SignInMethod,
) {
  return async () => {
    const provider = await fakeProvider({ issuer, clientId: 'client-1' })
    const providerSites = Object.fromEntries(hosts.map((host) => [host, provider]))
    const method = build(fetchFrom(providerSites))
    const { wica, fetch } = await testWica([method])
    const sites: Record<string, Site> = { ...providerSites, 'wica.test': fetch }
    const driver: SignInDriver = {
      method,
      signIn: (_wica, browser, who) =>
        redirectSignIn(browser as ReturnType<typeof browserOf>, method, who),
      failedSignIn: (_wica, browser) =>
        redirectSignIn(browser as ReturnType<typeof browserOf>, method, 'forger'),
    }
    return { wica, browser: () => browserOf(sites), driver }
  }
}

signInMethodConformance(
  'oidc (generic issuer)',
  setup(['idp.test'], 'https://idp.test', (fetch) =>
    oidcSignIn({
      id: 'corp',
      label: 'Corp',
      issuer: 'https://idp.test',
      clientId: 'client-1',
      clientSecret: 'secret',
      fetch,
    }),
  ),
)

signInMethodConformance(
  'github',
  setup(['github.com', 'api.github.com'], 'https://github.com', (fetch) =>
    githubSignIn({ clientId: 'client-1', clientSecret: 'secret', fetch }),
  ),
)

describe('OAuth client sign-in', () => {
  test('refuses a callback whose state is not the browser’s', async () => {
    const provider = await fakeProvider({ issuer: 'https://idp.test', clientId: 'client-1' })
    const method = oidcSignIn({
      id: 'corp',
      label: 'Corp',
      issuer: 'https://idp.test',
      clientId: 'client-1',
      fetch: fetchFrom({ 'idp.test': provider }),
    })
    const { wica, fetch } = await testWica([method])
    const sites = { 'idp.test': provider, 'wica.test': fetch }
    const victim = browserOf(sites)
    const attacker = browserOf(sites)
    // The victim has a flow of their own; the attacker hands them the callback of the attacker's.
    await victim.fetch(new Request(`${WICA}/auth/methods/corp/start`))
    const start = await attacker.fetch(new Request(`${WICA}/auth/methods/corp/start`))
    const callback = await attacker.fetch(new Request(start.headers.get('location') ?? ''))
    const answer = await victim.fetch(new Request(callback.headers.get('location') ?? ''))
    expect(answer.headers.get('location')).toBe('/sign-in?error=ProofRefused')
    expect(await wica.personOf(victim)).toBeNull()
    expect(await wica.countPeople()).toBe(0)
  })

  test('Google signs in with an ID token from accounts.google.com', async () => {
    const issuer = 'https://accounts.google.com'
    const provider = await fakeProvider({ issuer, clientId: 'client-1' })
    const sites = {
      'accounts.google.com': provider,
      'oauth2.googleapis.com': provider,
      'www.googleapis.com': provider,
    }
    const method = googleSignIn({
      clientId: 'client-1',
      clientSecret: 's',
      fetch: fetchFrom(sites),
    })
    const { wica, fetch, stores } = await testWica([method])
    const browser = browserOf({ ...sites, 'wica.test': fetch })
    await redirectSignIn(browser, method, 'ada')
    const person = await wica.personOf(browser)
    expect(await stores.people.owner({ provider: 'google', subject: 'sub-ada' })).toEqual({
      ok: true,
      value: person,
    })
  })

  test('Microsoft accepts the tenant the ID token names, and only that tenant when one is set', async () => {
    const tid = '11111111-2222-3333-4444-555555555555'
    const provider = await fakeProvider({
      issuer: `https://login.microsoftonline.com/${tid}/v2.0`,
      clientId: 'client-1',
      claims: () => ({ tid }),
    })
    const sites = { 'login.microsoftonline.com': provider }
    for (const [tenant, signedIn] of [
      ['common', true],
      [tid, true],
      ['99999999-0000-0000-0000-000000000000', false],
    ] as const) {
      const method = microsoftSignIn({
        clientId: 'client-1',
        clientSecret: 's',
        tenant,
        fetch: fetchFrom(sites),
      })
      const { wica, fetch } = await testWica([method])
      const browser = browserOf({ ...sites, 'wica.test': fetch })
      await redirectSignIn(browser, method, 'ada')
      expect((await wica.personOf(browser)) !== null).toBe(signedIn)
    }
  })

  test('Apple signs in from its form_post answer, with the name it sends once', async () => {
    const issuer = 'https://appleid.apple.com'
    const provider = await fakeProvider({ issuer, clientId: 'services-id' })
    const sites = { 'appleid.apple.com': provider }
    const key = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
    ])) as CryptoKeyPair
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', key.privateKey))
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8))}\n-----END PRIVATE KEY-----`
    const method = appleSignIn({
      clientId: 'services-id',
      teamId: 'TEAM',
      keyId: 'KEY',
      privateKey: pem,
      fetch: fetchFrom(sites),
    })
    const { wica, fetch, stores } = await testWica([method])
    const browser = browserOf({ ...sites, 'wica.test': fetch })
    const start = await browser.fetch(new Request(`${WICA}/auth/methods/apple/start`))
    const authorize = new URL(start.headers.get('location') ?? '')
    expect(authorize.searchParams.get('response_mode')).toBe('form_post')
    const { action, form } = (await (await browser.fetch(new Request(authorize))).json()) as {
      action: string
      form: Record<string, string>
    }
    const body = new URLSearchParams({
      ...form,
      user: JSON.stringify({ name: { firstName: 'Ada', lastName: 'Lovelace' } }),
    })
    await browser.follow(new Request(action, { method: 'POST', body }))
    const personId = await wica.personOf(browser)
    expect(personId).not.toBeNull()
    const person = await stores.people.get(personId ?? '')
    expect(person.ok && person.value?.name).toBe('Ada Lovelace')
  })
})

/** A company's OIDC provider whose ID tokens carry `claims`, and Ada signed in through it. */
async function company(claims: Record<string, unknown>, scimMethod?: string) {
  const provider = await fakeProvider({
    issuer: 'https://idp.test',
    clientId: 'client-1',
    claims: () => claims,
  })
  const method = oidcSignIn({
    id: 'corp',
    label: 'Corp',
    issuer: 'https://idp.test',
    clientId: 'client-1',
    orgsClaim: 'orgs',
    rolesClaim: 'roles',
    fetch: fetchFrom({ 'idp.test': provider }),
  })
  const t = await testWica(
    scimMethod === undefined
      ? [method]
      : { kind: 'sign-in', methods: [method], scim: { token: 't', method: scimMethod } },
  )
  const browser = browserOf({ 'idp.test': provider, 'wica.test': t.fetch })
  await redirectSignIn(browser, method, 'ada')
  const personId = (await t.wica.personOf(browser)) ?? ''
  const rolesNow = async () => {
    const viewer = await t.orgs.viewer(personId)
    return viewer.ok ? Object.fromEntries(viewer.value.organizations) : {}
  }
  return {
    ...t,
    personId,
    roles: await rolesNow(),
    rolesNow,
    /** Ada signs in once more, from another browser. */
    again: () =>
      redirectSignIn(browserOf({ 'idp.test': provider, 'wica.test': t.fetch }), method, 'ada'),
  }
}

describe('organizations and roles from OIDC claims (ADR 0030)', () => {
  test('a sign-in joins the organizations its claims name, created when Wica does not know them', async () => {
    const { roles, orgs } = await company({ orgs: ['Acme Labs', 'Initech'], roles: ['admin'] })
    expect(roles).toEqual({ 'acme-labs': 'admin', initech: 'admin' })
    const acme = await orgs.organization('acme-labs')
    expect(acme.ok && acme.value?.name).toBe('Acme Labs')
  })

  test('each organization may carry its own roles, and a role Wica does not know gives member', async () => {
    const { roles } = await company({
      orgs: [
        { name: 'Acme', roles: ['viewer', 'owner'] },
        { name: 'Initech', roles: ['engineer'] },
        { name: 'Umbrella' },
      ],
    })
    expect(roles).toEqual({ acme: 'owner', initech: 'member', umbrella: 'member' })
  })

  test('the same role claimed again leaves a temporary one until it ends', async () => {
    const t = await company({ orgs: ['Acme'], roles: ['member'] })
    const { personId, orgs } = t
    await orgs.setMember('acme', { personId: 'owner', role: 'owner' })
    const given = { organizationId: 'acme', personId, role: 'admin' as const }
    const until = new Date(Date.now() + 3_600_000)
    expect((await orgs.setTemporaryRole({ ...given, until })).ok).toBe(true)
    await t.again()
    expect(await t.rolesNow()).toEqual({ acme: 'admin' })
  })

  test('SCIM decides the memberships of the directory it manages, so claims give none', async () => {
    const { roles } = await company({ orgs: ['Acme'], roles: ['admin'] }, 'corp')
    expect(roles).toEqual({})
  })

  test('the email a provider verified is kept, so an admin finds the person by it', async () => {
    const verified = await company({ email: 'Ada@Acme.example', email_verified: true })
    expect(await verified.stores.people.byEmail('ada@acme.example')).toEqual({
      ok: true,
      value: [verified.personId],
    })
    const unverified = await company({ email: 'ada@acme.example', email_verified: false })
    expect(await unverified.stores.people.byEmail('ada@acme.example')).toEqual({
      ok: true,
      value: [],
    })
  })
})
