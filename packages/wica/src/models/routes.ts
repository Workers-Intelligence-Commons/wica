// Access to models in the public API (ADR 0008, 0022), mounted under `/api/models`: the models the
// caller's access reaches, and at each level, the person's, an organization's and the instance's,
// the providers with how that level reaches them, where its managers connect a key or sign in,
// and the model servers it added (ADR 0049). Every route asks the authorization first (ADR 0040),
// but the address a provider sends the browser back to and how that sign-in ended, which the
// sign-in's state proves; a key goes in and never comes back (ADR 0013).

import {
  apiPaths,
  interfacePages,
  type ModelKeyBody,
  type ModelServerBody,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import {
  type Action,
  authenticated,
  type AuthorizedEnv,
  type Authorization,
  gate,
  ownerResource,
  refuse,
  type Resource,
} from '../authz/port.ts'
import type { OrgStore, Owner } from '../orgs/port.ts'
import type { ModelAccess, ModelAccessFailure } from './port.ts'

export type ModelRoutesOptions = {
  readonly authenticator: Authenticator
  readonly authorization: Authorization
  readonly access: ModelAccess
  readonly orgs: Pick<OrgStore, 'viewer'>
  /**
   * Wica's own origin as its deployment configures or binds it, which the address a provider
   * sends the browser back to starts with; absent, the origin the request names.
   */
  readonly ownAddress?: (request: Request) => string
  /**
   * The interface's page the browser goes on to after a provider's sign-in, at the interface's
   * address; absent, `interfacePages.modelSignIn` on Wica's own origin.
   */
  readonly backPage?: string
}

type Env = AuthorizedEnv

const body = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const KEY_MAX = 10_000
const ANSWER_MAX = 10_000
/** How often a waiting sign-in stream sends a comment line, below every server's idle timeout. */
export const KEEP_ALIVE_MS = 5_000

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

function readKey(value: unknown): ModelKeyBody | null {
  if (!isRecord(value) || !isText(value.key, KEY_MAX)) return null
  if (value.env === undefined) return { key: value.key.trim() }
  if (!isRecord(value.env)) return null
  const entries = Object.entries(value.env)
  if (entries.length > 20 || !entries.every(([, v]) => isText(v, KEY_MAX))) return null
  return { key: value.key.trim(), env: Object.fromEntries(entries) as Record<string, string> }
}

const NAME_MAX = 100
const URL_MAX = 2000

function readServer(value: unknown): ModelServerBody | null {
  if (!isRecord(value) || !isText(value.name, NAME_MAX) || !isText(value.baseUrl, URL_MAX))
    return null
  if (value.api !== 'chat-completions' && value.api !== 'responses') return null
  if (value.machine !== undefined && !isText(value.machine, NAME_MAX)) return null
  if (value.key !== undefined && !isText(value.key, KEY_MAX)) return null
  return {
    name: value.name.trim(),
    baseUrl: value.baseUrl.trim(),
    api: value.api,
    ...(value.machine === undefined ? {} : { machine: value.machine.trim() }),
    ...(value.key === undefined ? {} : { key: value.key.trim() }),
  }
}

/**
 * How long the address a provider sends the browser back to waits for the sign-in to end, so that
 * the page it leads to says at once whether it worked. Exchanging the code takes a few seconds.
 */
const CALLBACK_WAIT_MS = 15_000

const refusal = (c: Context, failure: ModelAccessFailure) => {
  switch (failure._tag) {
    case 'RefusedSetting':
      return refuse(
        c,
        'InvalidRequest',
        `This provider takes no setting ${failure.name} of this form.`,
      )
    case 'KeyRefused':
      return refuse(c, 'KeyRefused', failure.reason)
    case 'ProviderUnreachable':
      return refuse(c, 'ProviderUnreachable', failure.reason)
    case 'UnknownProvider':
      return refuse(c, 'UnknownProvider')
    case 'UnknownSignIn':
      return refuse(c, 'UnknownSignIn')
    case 'UnknownServer':
      return refuse(c, 'UnknownServer')
    case 'InvalidServer':
      return refuse(c, 'InvalidRequest', failure.reason)
    case 'SecretWithheld':
      return refuse(c, 'SecretWithheld', failure.reason)
    case 'NoSecrets':
      return refuse(c, 'NotOffered', 'This server keeps no secrets.')
    case 'StorageUnavailable':
    case 'SecretsUnavailable':
      return refuse(c, 'StorageUnavailable')
  }
}

/** Whose access a route of a level reaches, and what managing it asks. */
type Level = { readonly owner: Owner; readonly action: Action; readonly resource: Resource }

/** A level's access is managed by whoever manages the models of what the owner holds. */
const managing = (owner: Owner): Level => ({
  owner,
  action: 'model.manage',
  resource: ownerResource(owner),
})

export function modelRoutes(options: ModelRoutesOptions): Hono<Env> {
  const { authenticator, authorization, access } = options
  const app = new Hono<Env>()
  // The provider sends the browser back here. On a loopback address it may come without the
  // person's session, so these routes ask for none: the sign-in's whole state proves it. The
  // browser goes on to the interface's page, which asks how the sign-in ended.
  const backPage = options.backPage ?? interfacePages.modelSignIn
  app.get('/sign-ins/callback', async (c) => {
    const query = new URL(c.req.url).searchParams
    const state = query.get('state') ?? ''
    const given = await access.callback(query)
    if (given.ok) await access.signInBack(state, CALLBACK_WAIT_MS)
    return c.redirect(`${backPage}?state=${encodeURIComponent(state)}`, 303)
  })
  app.get('/sign-ins/back', async (c) => {
    const back = await access.signInBack(c.req.query('state') ?? '', 0)
    return back.ok ? c.json(back.value) : refusal(c, back.failure)
  })
  app.use(authenticated(authenticator))
  const { deny } = gate(authorization, options.orgs)

  app.get('/', async (c) => {
    const organizationId = c.req.query('organization')
    if (organizationId !== undefined) {
      // A member spends the organization's access; anyone else sees none of it.
      const refused = await deny(c, 'agent.create', { kind: 'organization', id: organizationId })
      if (refused) return refused
    }
    const listed = await access.models({
      principal: c.var.principal,
      ...(organizationId === undefined ? {} : { organizationId }),
    })
    if (!listed.ok) return refusal(c, listed.failure)
    return listed.value.models.length === 0 ? refuse(c, 'Forbidden') : c.json(listed.value)
  })

  app.post('/sign-ins/:id/answer', async (c) => {
    // Answering is managing access; the store then lets only the person who started it answer.
    const refused = await deny(c, 'model.manage', { kind: 'person', id: c.var.person })
    if (refused) return refused
    const given = await body(c)
    if (!isRecord(given) || !isText(given.answer, ANSWER_MAX)) return refuse(c, 'InvalidRequest')
    const answered = await access.answer(c.req.param('id'), c.var.person, given.answer.trim())
    return answered.ok ? c.body(null, 204) : refusal(c, answered.failure)
  })

  /** The routes of one level, under `path`. */
  const level = (path: string, levelOf: (c: Context<Env>) => Level) => {
    const managed = async (c: Context<Env>): Promise<Level | Response> => {
      const found = levelOf(c)
      return (await deny(c, found.action, found.resource)) ?? found
    }
    app.get(path, async (c) => {
      const found = await managed(c)
      if (found instanceof Response) return found
      const listed = await access.access(found.owner)
      return listed.ok ? c.json(listed.value) : refusal(c, listed.failure)
    })
    app.put(`${path}/:provider/key`, async (c) => {
      const found = await managed(c)
      if (found instanceof Response) return found
      const key = readKey(await body(c))
      if (key === null) return refuse(c, 'InvalidRequest')
      const connected = await access.connectKey(
        found.owner,
        c.req.param('provider') ?? '',
        key.key,
        key.env,
      )
      return connected.ok ? c.json(connected.value) : refusal(c, connected.failure)
    })
    app.delete(`${path}/:provider`, async (c) => {
      const found = await managed(c)
      if (found instanceof Response) return found
      const removed = await access.disconnect(found.owner, c.req.param('provider') ?? '')
      return removed.ok ? c.body(null, 204) : refusal(c, removed.failure)
    })
    // A model server is added once it answered, through the machine the person may use.
    app.post(`${path}/servers`, async (c) => {
      const found = await managed(c)
      if (found instanceof Response) return found
      const server = readServer(await body(c))
      if (server === null) return refuse(c, 'InvalidRequest')
      const added = await access.addServer(found.owner, server, c.var.principal)
      return added.ok ? c.json(added.value, 201) : refusal(c, added.failure)
    })
    app.delete(`${path}/servers/:server`, async (c) => {
      const found = await managed(c)
      if (found instanceof Response) return found
      const removed = await access.removeServer(found.owner, c.req.param('server') ?? '')
      return removed.ok ? c.body(null, 204) : refusal(c, removed.failure)
    })
    // The sign-in runs while this answer streams its events; the person's answers to its
    // prompts arrive through `/sign-ins/:id/answer`.
    app.post(`${path}/:provider/sign-in`, async (c) => {
      const found = await managed(c)
      if (found instanceof Response) return found
      const started = await access.signIn(
        found.owner,
        c.req.param('provider') ?? '',
        c.var.person,
        c.req.raw.signal,
        // The rights are read again before the credential is kept: they may change meanwhile.
        async () => {
          const decided = await authorization.may(c.var.principal, found.action, found.resource)
          return decided.ok && decided.value
        },
        // Never the request's own address when the deployment knows its own: a request can name
        // any host, such as 127.0.0.1 to pass for a Wica on the person's computer.
        new URL(apiPaths.modelSignInCallback(), options.ownAddress?.(c.req.raw) ?? c.req.url).href,
      )
      if (!started.ok) return refusal(c, started.failure)
      const events = started.value
      const encoder = new TextEncoder()
      // A sign-in waits silently while the person is on the provider's page, and servers close
      // a connection that stays quiet (Bun after 10 seconds), which would end the sign-in before
      // the browser comes back. A comment line keeps it open, and readers skip it.
      let beat: ReturnType<typeof setInterval> | undefined
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          beat = setInterval(
            () => controller.enqueue(encoder.encode(': waiting\n\n')),
            KEEP_ALIVE_MS,
          )
          try {
            for await (const event of events)
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
            controller.close()
          } finally {
            clearInterval(beat)
          }
        },
        cancel() {
          clearInterval(beat)
        },
      })
      return new Response(stream, {
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      })
    })
  }

  level('/access/person', (c) => managing({ kind: 'person', personId: c.var.person }))
  level('/access/organizations/:org', (c) =>
    managing({ kind: 'organization', organizationId: c.req.param('org') ?? '' }),
  )
  level('/access/instance', () => managing({ kind: 'instance' }))

  return app
}
