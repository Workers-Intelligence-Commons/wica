import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import * as samlify from 'samlify'
import { samlSignIn } from '../../src/auth/adapters/saml/method.ts'
import { type SignInDriver, signInMethodConformance } from '../../src/auth/conformance.ts'
import { browserOf, HUB, testHub } from './harness.ts'

// The keys in `fixtures/` serve these tests only: one signs for the fake identity provider, the
// other for a forger the hub was never told about.
const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')

const sso = 'https://idp.test/sso'
const identityProvider = (key: string) =>
  samlify.IdentityProvider({
    entityID: 'https://idp.test/metadata',
    privateKey: fixture(`saml-${key}.key`),
    signingCert: fixture(`saml-${key}.crt`),
    wantAuthnRequestsSigned: false,
    nameIDFormat: ['urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified'],
    singleSignOnService: [{ Binding: samlify.Constants.namespace.binding.redirect, Location: sso }],
  })
const published = identityProvider('idp')
const forger = identityProvider('forger')

/** The identity provider's site: it signs in `who=` from the query, as `forger` if asked. */
function idpSite(spMetadata: () => Promise<string>) {
  return async (request: Request) => {
    const url = new URL(request.url)
    const who = url.searchParams.get('who') ?? 'ada'
    const sp = samlify.ServiceProvider({ metadata: await spMetadata() })
    const info = await published.parseLoginRequest(sp, 'redirect', {
      query: Object.fromEntries(url.searchParams),
      octetString: '',
    })
    const signer = who === 'forger' ? forger : published
    const answer = (await signer.createLoginResponse(sp, { ...info }, 'post', {
      email: who === 'forger' ? 'ada' : who,
    })) as { context: string; entityEndpoint: string }
    // The browser would post this form to the hub from the identity provider's site.
    return Response.json({ action: answer.entityEndpoint, SAMLResponse: answer.context })
  }
}

async function signIn(browser: ReturnType<typeof browserOf>, who: string) {
  const start = await browser.fetch(new Request(`${HUB}/auth/methods/corp/start`))
  const login = new URL(start.headers.get('location') ?? '')
  login.searchParams.set('who', who)
  const { action, SAMLResponse } = (await (await browser.fetch(new Request(login))).json()) as {
    action: string
    SAMLResponse: string
  }
  const page = await browser.fetch(
    new Request(action, { method: 'POST', body: new URLSearchParams({ SAMLResponse }) }),
  )
  // The hub's page posts the answer again, from the hub's site.
  const finish = (await page.text()).match(/action="([^"]+)"/)?.[1] ?? ''
  return browser.fetch(
    new Request(new URL(finish, HUB), {
      method: 'POST',
      body: new URLSearchParams({ SAMLResponse }),
    }),
  )
}

async function setup() {
  const method = samlSignIn({
    id: 'corp',
    label: 'Corp',
    identityProviderMetadata: published.getMetadata(),
    hubUrl: HUB,
  })
  const { hub, fetch, stores } = await testHub([method])
  const spMetadata = async () =>
    (await fetch(new Request(`${HUB}/auth/methods/corp/metadata`))).text()
  const sites = { 'hub.test': fetch, 'idp.test': idpSite(spMetadata) }
  const driver: SignInDriver = {
    method,
    signIn: (_hub, browser, who) => signIn(browser as ReturnType<typeof browserOf>, who),
    failedSignIn: (_hub, browser) => signIn(browser as ReturnType<typeof browserOf>, 'forger'),
  }
  return { hub, stores, browser: () => browserOf(sites), driver }
}

signInMethodConformance('saml', setup)

test('SAML refuses an answer replayed in a browser that did not ask for it', async () => {
  const { hub, browser } = await setup()
  const ada = browser()
  const start = await ada.fetch(new Request(`${HUB}/auth/methods/corp/start`))
  const login = new URL(start.headers.get('location') ?? '')
  const { SAMLResponse } = (await (await ada.fetch(new Request(login))).json()) as {
    SAMLResponse: string
  }
  const other = browser()
  await other.fetch(new Request(`${HUB}/auth/methods/corp/start`))
  const answer = await other.fetch(
    new Request(`${HUB}/auth/methods/corp/finish`, {
      method: 'POST',
      body: new URLSearchParams({ SAMLResponse }),
    }),
  )
  expect(answer.headers.get('location')).toBe('/sign-in?error=ProofRefused')
  expect(await hub.personOf(other)).toBeNull()
})
