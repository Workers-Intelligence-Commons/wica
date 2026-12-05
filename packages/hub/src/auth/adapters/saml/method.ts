import { validate } from '@authenio/samlify-node-xmllint'
import { Hono } from 'hono'
import * as samlify from 'samlify'
import { clearCookie, readCookie, setCookie } from '../../cookies.ts'
import type { SignInContext, SignInMethod } from '../../port.ts'

// Signing in from a company's directory with SAML 2.0, as a service provider. The hub sends the
// browser to the identity provider with an AuthnRequest, and accepts only a signed answer to that
// request, for this hub, within its validity. samlify checks the signatures and the conditions,
// and xmllint the XML schema. It needs Node's crypto, so this method runs on Compose and locally.

export type SamlOptions = {
  readonly id: string
  readonly label: string
  /** The identity provider's metadata, in XML. */
  readonly identityProviderMetadata: string
  /** The hub's public address, from which its entity ID and callback are made. */
  readonly hubUrl: string
  /** The attribute holding the person's display name; the NameID otherwise. */
  readonly nameAttribute?: string
}

samlify.setSchemaValidator({ validate })

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function samlSignIn(options: SamlOptions): SignInMethod {
  const path = `/auth/methods/${options.id}`
  const base = new URL(path, options.hubUrl).href
  const cookie = `wica_saml_${options.id.replace(/[^a-zA-Z0-9]/g, '_')}`
  const idp = samlify.IdentityProvider({ metadata: options.identityProviderMetadata })
  const sp = samlify.ServiceProvider({
    entityID: `${base}/metadata`,
    wantAssertionsSigned: true,
    allowUnsolicitedResponse: false,
    assertionConsumerService: [
      { Binding: samlify.Constants.namespace.binding.post, Location: `${base}/acs` },
    ],
  })

  return {
    id: options.id,
    label: options.label,
    flow: 'redirect',
    routes(context: SignInContext) {
      const app = new Hono()

      // The service provider's metadata, which the company gives its identity provider.
      app.get('/metadata', (c) =>
        c.body(sp.getMetadata(), 200, { 'content-type': 'application/xml' }),
      )

      app.get('/start', (c) => {
        const { context: url, id } = sp.createLoginRequest(idp, 'redirect')
        c.header('set-cookie', setCookie(c.req.raw, cookie, id, { maxAgeSeconds: 600, path }))
        return c.redirect(url, 302)
      })

      // The identity provider posts the answer from its own site, so the browser sends none of
      // the hub's cookies with it. A page of the hub posts it again, from the hub's site.
      app.post('/acs', async (c) => {
        const form = await c.req.formData().catch(() => new FormData())
        const response = form.get('SAMLResponse')
        if (typeof response !== 'string')
          return c.redirect(`${context.failedTo}?error=ProofRefused`, 303)
        return c.html(
          `<!doctype html><html><body onload="document.forms[0].submit()"><form method="post" action="${path}/finish"><input type="hidden" name="SAMLResponse" value="${escape(response)}"><noscript><button>Continue</button></noscript></form></body></html>`,
        )
      })

      app.post('/finish', async (c) => {
        const failed = (tag: string) => {
          c.header('set-cookie', clearCookie(c.req.raw, cookie, path))
          return c.redirect(`${context.failedTo}?error=${tag}`, 303)
        }
        const requestId = readCookie(c.req.raw, cookie)
        if (requestId === undefined) return failed('FlowExpired')
        const form = await c.req.formData().catch(() => new FormData())
        const response = form.get('SAMLResponse')
        if (typeof response !== 'string') return failed('ProofRefused')
        let extract: { nameID?: unknown; attributes?: Record<string, unknown> }
        try {
          const parsed = await sp.parseLoginResponse(
            idp,
            'post',
            { body: { SAMLResponse: response } },
            { inResponseTo: requestId },
          )
          extract = parsed.extract as typeof extract
        } catch {
          return failed('ProofRefused')
        }
        if (typeof extract.nameID !== 'string' || extract.nameID === '')
          return failed('ProofRefused')
        const named = options.nameAttribute
          ? extract.attributes?.[options.nameAttribute]
          : undefined
        const completed = await context.complete(c.req.raw, {
          subject: extract.nameID,
          name: typeof named === 'string' && named !== '' ? named : extract.nameID,
        })
        if (!completed.ok) return failed(completed.failure._tag)
        c.header('set-cookie', clearCookie(c.req.raw, cookie, path))
        for (const value of completed.value.setCookies)
          c.header('set-cookie', value, { append: true })
        return c.redirect(context.returnTo, 303)
      })

      return app
    },
  }
}
