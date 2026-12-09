// Access to models in the public API (ADR 0008, 0022), mounted under `/api/models`: the models the
// caller's access reaches, and at each level, the person's, an organization's and the instance's,
// the providers with how that level reaches them, where its managers connect a key or sign in.
// Every route asks the authorization first (ADR 0020); a key goes in and never comes back (ADR
// 0013).

import type { ModelKeyBody } from '@workers-intelligence-commons/wica-client/api'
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
}

type Env = AuthorizedEnv

const body = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const KEY_MAX = 10_000
const ANSWER_MAX = 10_000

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
      )
      if (!started.ok) return refusal(c, started.failure)
      const events = started.value
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          for await (const event of events)
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
          controller.close()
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
