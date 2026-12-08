import {
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  type StreamRead,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { type Agent, type AgentFailure, agentResource, seeing, talking } from '../agents/port.ts'
import type { Principal } from '../auth/port.ts'
import { type Action, ownerIdOf, type Resource } from '../authz/port.ts'
import type { Contribution } from '../consent/port.ts'
import type { Result } from '../result.ts'
import { type Owner as SecretOwner, secretResource } from '../secrets/port.ts'
import {
  readAnswer,
  readCap,
  readConsent,
  readContributor,
  readDecision,
  readMemory,
  readNewAgent,
  readNotificationSettings,
  readPatch,
  readRules,
  readSecretName,
  readSecretValue,
  readSend,
  readTimer,
  readTitle,
  readToolAnswer,
  readWakeLimit,
} from './bodies.ts'
import type { ApiOptions, StreamConnection } from './port.ts'
import { agentView, notificationSettingsView, secretView, timerView } from './views.ts'

/** Changes one HTTP read returns at most; a reader asks again from the last one. */
const PAGE = 500

const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    { error, ...(reason === undefined ? {} : { reason }) } satisfies ApiError,
    API_ERROR_STATUS[error] as ContentfulStatusCode,
  )

/** The API's refusal for a failure of the agents module. Someone else's agent looks unknown. */
function refusal(c: Context, failure: AgentFailure) {
  switch (failure._tag) {
    case 'Forbidden':
      return refuse(c, 'UnknownAgent')
    case 'InvalidTimer':
    case 'InvalidLimit':
    case 'NotOffered':
    case 'DailyLimitReached':
      return refuse(c, failure._tag, failure.reason)
    default:
      return refuse(c, failure._tag)
  }
}

/**
 * Bytes a platform's socket holds unsent: Bun counts them with a method, Node's `ws` and browsers
 * with a property; Cloudflare tells nothing, and sends as it goes.
 */
function buffered(raw: unknown): number {
  const socket = raw as { getBufferedAmount?: () => number; bufferedAmount?: number } | undefined
  return socket?.getBufferedAmount?.() ?? socket?.bufferedAmount ?? 0
}

const body = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)

/** The answer to an action: its view, or no content when the view is empty, or the refusal. */
async function answer<A>(
  c: Context,
  result: Promise<Result<A, AgentFailure>>,
  view: (value: A) => unknown,
  status: 200 | 201 = 200,
) {
  const done = await result
  if (!done.ok) return refusal(c, done.failure)
  const shown = view(done.value)
  return shown === undefined ? c.body(null, 204) : c.json(shown as object, status)
}
const nothing = () => undefined

/** A contribution mark as the API shows it. */
const contributionView = (mark: Contribution) => ({
  conversationId: mark.conversationId,
  version: mark.version,
  contributedAt: mark.contributedAt.toISOString(),
})

/** The owner of a person's secrets. */
const personal = (person: string): SecretOwner => ({ kind: 'person', id: person })

type Env = {
  Variables: {
    principal: Principal
    /** Whose agents, threads and settings the request reaches: the person's, or a guest's. */
    person: string
  }
}

/**
 * The public API, mounted under `/api`. Every route asks the authorization before it acts, as the
 * request's principal: a person, an agent, or a guest, which reaches only its own loose threads.
 */
export function apiRoutes(options: ApiOptions): Hono<Env> {
  const { authenticator, authorization, agents, log, rights } = options
  const webhookPath = options.webhookPath ?? ((token) => `/agents/hooks/${token}`)
  const app = new Hono<Env>()

  app.use(async (c, next) => {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    const principal = found.value
    if (principal === null) return refuse(c, 'Unauthenticated')
    c.set('principal', principal)
    c.set('person', ownerIdOf(principal))
    await next()
  })

  /** `null` when the principal may do `action` on `resource`, or the refusal to send. */
  const deny = async (c: Context<Env>, action: Action, resource: Resource) => {
    const decided = await authorization.may(c.var.principal, action, resource)
    if (!decided.ok) return refuse(c, 'StorageUnavailable')
    return decided.value ? null : refuse(c, 'Forbidden')
  }
  /** What the request's person owns as a whole: their settings, lists and new agents. */
  const self = (c: Context<Env>): Resource => ({ kind: 'person', id: c.var.person })

  /**
   * The agent or loose thread of the route's `:id` once the principal may do `action` on it, or
   * the refusal: one it may not even see looks unknown.
   */
  const reach = async (
    c: Context<Env>,
    action: Action | ((agent: Agent) => Action),
  ): Promise<Agent | Response> => {
    const found = await agents.find(c.req.param('id') ?? '')
    if (!found.ok) return refusal(c, found.failure)
    const agent = found.value
    if (agent === null) return refuse(c, 'UnknownAgent')
    const resource = agentResource(agent)
    const seen = await authorization.may(c.var.principal, seeing(agent), resource)
    if (!seen.ok) return refuse(c, 'StorageUnavailable')
    if (!seen.value) return refuse(c, 'UnknownAgent')
    const wanted = typeof action === 'function' ? action(agent) : action
    if (wanted === seeing(agent)) return agent
    return (await deny(c, wanted, resource)) ?? agent
  }

  app.get('/agents', async (c) => {
    const refused = await deny(c, 'agent.see', self(c))
    if (refused) return refused
    return answer(c, agents.list(c.var.person), (list) => ({ agents: list.map(agentView) }))
  })
  app.post('/agents', async (c) => {
    const refused = await deny(c, 'agent.create', self(c))
    if (refused) return refused
    const request = readNewAgent(await body(c))
    if (request === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.create(c.var.person, request), agentView, 201)
  })
  app.get('/agents/:id', async (c) => {
    const agent = await reach(c, seeing)
    if (agent instanceof Response) return agent
    return c.json(agentView(agent))
  })
  app.patch('/agents/:id', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const patch = readPatch(await body(c))
    if (patch === null) return refuse(c, 'InvalidRequest')
    const { owner: person, id } = agent
    if (patch.name !== undefined) {
      const renamed = await agents.rename(person, id, patch.name)
      if (!renamed.ok) return refusal(c, renamed.failure)
    }
    if (patch.stopped !== undefined) {
      const changed = await agents.setStopped(person, id, patch.stopped)
      if (!changed.ok) return refusal(c, changed.failure)
    }
    return answer(c, agents.get(person, id), agentView)
  })
  app.get('/agents/:id/children', async (c) => {
    const agent = await reach(c, seeing)
    if (agent instanceof Response) return agent
    return answer(c, agents.children(agent.owner, agent.id), (list) => ({
      agents: list.map(agentView),
    }))
  })

  /** A guest's message counts toward its daily count; `null` when it may send it. */
  const counted = async (c: Context<Env>) => {
    const { principal } = c.var
    if (principal.kind !== 'guest') return null
    if (!options.guestMessage) return refuse(c, 'DailyLimitReached')
    const room = await options.guestMessage(principal.guestId)
    if (!room.ok) return refuse(c, 'StorageUnavailable')
    return room.value ? null : refuse(c, 'DailyLimitReached', 'Come back tomorrow, or sign in.')
  }

  app.post('/agents/:id/messages', async (c) => {
    const agent = await reach(c, talking)
    if (agent instanceof Response) return agent
    const message = readSend(await body(c))
    if (message === null) return refuse(c, 'InvalidRequest')
    if (message.model !== undefined) {
      const reached = await options.models.reaches(agent, message.model)
      if (!reached.ok) return refuse(c, 'StorageUnavailable')
      if (!reached.value)
        return refuse(c, 'NotOffered', 'No access you have reaches this model: pick another one.')
    }
    const limited = await counted(c)
    if (limited) return limited
    const { parts, reasoning, id, model } = message
    return answer(
      c,
      agents.send(agent.owner, agent.id, parts, { reasoning, actionId: id, model }),
      nothing,
    )
  })
  app.post('/agents/:id/decisions', async (c) => {
    const agent = await reach(c, talking)
    if (agent instanceof Response) return agent
    const decision = readDecision(await body(c))
    if (decision === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.decide(agent.owner, agent.id, decision.callId, decision.decision),
      nothing,
    )
  })
  app.post('/agents/:id/answers', async (c) => {
    const agent = await reach(c, talking)
    if (agent instanceof Response) return agent
    const given = readAnswer(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.answer(agent.owner, agent.id, given.callId, given.answer), nothing)
  })
  app.post('/agents/:id/tool-answers', async (c) => {
    const agent = await reach(c, talking)
    if (agent instanceof Response) return agent
    const given = readToolAnswer(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.answerTool(agent.owner, agent.id, given.callId, given.answer), nothing)
  })
  app.post('/agents/:id/interrupt', async (c) => {
    const agent = await reach(c, talking)
    if (agent instanceof Response) return agent
    return answer(c, agents.interrupt(agent.owner, agent.id), nothing)
  })
  app.post('/agents/:id/resume', async (c) => {
    const agent = await reach(c, talking)
    if (agent instanceof Response) return agent
    return answer(c, agents.resume(agent.owner, agent.id), nothing)
  })

  app.get('/agents/:id/timers', async (c) => {
    const agent = await reach(c, seeing)
    if (agent instanceof Response) return agent
    return answer(c, agents.timers(agent.owner, agent.id), (list) => ({
      timers: list.map(timerView),
    }))
  })
  app.post('/agents/:id/timers', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const timer = readTimer(await body(c))
    if (timer === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setTimer(agent.owner, agent.id, timer), timerView, 201)
  })
  app.delete('/agents/:id/timers/:timer', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    return answer(
      c,
      agents.cancelTimer(agent.owner, agent.id, c.req.param('timer')),
      (cancelled) => ({
        cancelled,
      }),
    )
  })

  app.get('/agents/:id/memory', async (c) => {
    const agent = await reach(c, seeing)
    if (agent instanceof Response) return agent
    return answer(c, agents.memory(agent.owner, agent.id), (text) => ({ text }))
  })
  app.put('/agents/:id/memory', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const text = readMemory(await body(c))
    if (text === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setMemory(agent.owner, agent.id, text), nothing)
  })
  app.post('/agents/:id/webhook', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    return answer(
      c,
      agents.newWebhook(agent.owner, agent.id),
      (token) => ({ token, url: new URL(webhookPath(token), c.req.url).href }),
      201,
    )
  })
  app.put('/agents/:id/budget', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const given = readCap(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setBudget(agent.owner, agent.id, given.cap), nothing)
  })
  app.put('/agents/:id/wake-limit', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const given = readWakeLimit(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setWakeLimit(agent.owner, agent.id, given.daily), nothing)
  })

  app.post('/threads', async (c) => {
    const refused = await deny(c, 'thread.start', self(c))
    if (refused) return refused
    const title = readTitle(await body(c))
    if (title === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.startThread(c.var.person, title), agentView, 201)
  })
  app.get('/threads', async (c) => {
    const refused = await deny(c, 'thread.see', self(c))
    if (refused) return refused
    return answer(c, agents.searchThreads(c.var.person, c.req.query('q') ?? ''), (list) => ({
      threads: list.map(agentView),
    }))
  })
  app.post('/threads/:id/promote', async (c) => {
    const thread = await reach(c, 'thread.promote')
    if (thread instanceof Response) return thread
    const refused = await deny(c, 'agent.create', { kind: 'person', id: thread.owner })
    if (refused) return refused
    const request = readNewAgent(await body(c))
    if (request === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.promoteThread(thread.owner, thread.id, request), agentView, 201)
  })

  /** `null` when the principal may change the request's person's own settings. */
  const settings = (c: Context<Env>) => deny(c, 'settings.manage', self(c))

  app.get('/settings/notifications', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    return answer(c, agents.notificationSettings(c.var.person), notificationSettingsView)
  })
  app.get('/settings/notification-channels', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    return c.json({ channels: agents.notificationChannels() })
  })
  app.put('/settings/notifications', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    const given = readNotificationSettings(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    // The link an address's owner opens to confirm it, on this server's own address.
    const origin = new URL(c.req.url).origin
    const link = (token: string) =>
      `${origin}/api/settings/notifications/confirm?token=${encodeURIComponent(token)}`
    return answer(c, agents.setNotificationSettings(c.var.person, given, link), nothing)
  })
  // Opened from the email, in the person's signed-in browser: back to the settings after.
  app.get('/settings/notifications/confirm', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    const confirmed = await agents.confirmTarget(c.var.person, c.req.query('token') ?? '')
    if (confirmed.ok)
      return c.redirect(
        `/settings/notifications?confirmed=${encodeURIComponent(confirmed.value)}`,
        303,
      )
    if (confirmed.failure._tag === 'UnknownConfirmation')
      return c.redirect('/settings/notifications?error=UnknownConfirmation', 303)
    return refusal(c, confirmed.failure)
  })
  app.get('/settings/permissions', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    return answer(c, agents.permissionRules(c.var.person), (rules) => ({ rules }))
  })
  app.put('/settings/permissions', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    const rules = readRules(await body(c))
    if (rules === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setPermissionRules(c.var.person, rules), nothing)
  })

  // Secrets: the value goes in and never comes back (ADR 0013). A person writes their own under
  // `/settings`; an organization's admins write its secrets, such as the model keys its agents
  // spend, and the instance's admins the instance's.
  const { secrets, consents } = options
  /** The owner of the secrets a route reaches, and what managing them as a whole asks. */
  type SecretScope = { readonly owner: SecretOwner; readonly whole: Resource }
  const secretRoutes = (path: string, scopeOf: (c: Context<Env>) => SecretScope) => {
    app.get(path, async (c) => {
      const { owner, whole } = scopeOf(c)
      const refused = await deny(c, 'secret.manage', whole)
      if (refused) return refused
      if (!secrets) return refuse(c, 'NotOffered')
      const list = await secrets.list(owner)
      if (!list.ok) return refuse(c, 'StorageUnavailable')
      return c.json({ secrets: list.value.map(secretView) })
    })
    app.put(`${path}/:name`, async (c) => {
      const { owner } = scopeOf(c)
      const name = readSecretName(c.req.param('name'))
      const refused = await deny(c, 'secret.manage', secretResource({ owner, name: name ?? '' }))
      if (refused) return refused
      if (!secrets) return refuse(c, 'NotOffered')
      const value = readSecretValue(await body(c))
      if (name === null || value === null) return refuse(c, 'InvalidRequest')
      const written = await secrets.write({ owner, name }, { kind: 'key', key: value })
      if (!written.ok) return refuse(c, 'StorageUnavailable')
      return c.json(secretView(written.value))
    })
    app.delete(`${path}/:name`, async (c) => {
      const { owner } = scopeOf(c)
      const name = readSecretName(c.req.param('name'))
      const refused = await deny(c, 'secret.manage', secretResource({ owner, name: name ?? '' }))
      if (refused) return refused
      if (!secrets) return refuse(c, 'NotOffered')
      if (name === null) return refuse(c, 'InvalidRequest')
      // Removing a secret that is not there leaves the same state: no secret of that name.
      const removed = await secrets.remove({ owner, name })
      return removed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
    })
  }
  secretRoutes('/settings/secrets', (c) => ({ owner: personal(c.var.person), whole: self(c) }))
  secretRoutes('/organizations/:org/secrets', (c) => {
    const id = c.req.param('org') ?? ''
    return { owner: { kind: 'organization', id }, whole: { kind: 'organization', id } }
  })
  secretRoutes('/instance/secrets', () => ({
    owner: { kind: 'instance' },
    whole: secretResource({ owner: { kind: 'instance' }, name: '' }),
  }))

  // The association's texts, which every account of the official instance accepts (ADR 0015).
  app.get('/settings/consents', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    if (!consents) return c.json({ texts: [] })
    const pending = await consents.pending(c.var.person)
    return pending.ok ? c.json({ texts: pending.value }) : refuse(c, 'StorageUnavailable')
  })
  app.put('/settings/consents/:id', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    const read = readConsent(await body(c))
    if (read === null) return refuse(c, 'InvalidRequest')
    if (!consents) return refuse(c, 'NotOffered')
    const accepted = await consents.accept(
      c.var.person,
      c.req.param('id'),
      read.version,
      options.now(),
    )
    if (accepted.ok) return c.body(null, 204)
    switch (accepted.failure._tag) {
      case 'OutdatedVersion':
        return refuse(c, 'OutdatedVersion', 'The text changed: read it again.')
      case 'StorageUnavailable':
        return refuse(c, 'StorageUnavailable')
      default:
        return refuse(c, 'NotOffered')
    }
  })

  // A person who contributes gives a conversation, an agent's or a loose thread's, to the commons.
  app.put('/agents/:id/contribution', async (c) => {
    const agent = await reach(c, 'agent.manage')
    if (agent instanceof Response) return agent
    if (!consents) return refuse(c, 'NotOffered')
    const marked = await consents.markContributed(agent.id, agent.owner, options.now())
    if (marked.ok) return c.json(contributionView(marked.value))
    switch (marked.failure._tag) {
      case 'StorageUnavailable':
        return refuse(c, 'StorageUnavailable')
      case 'NotContributor':
        return refuse(c, 'Forbidden', 'Turn contributing on first.')
      default:
        return refuse(c, 'NotOffered')
    }
  })
  app.get('/agents/:id/contribution', async (c) => {
    const agent = await reach(c, seeing)
    if (agent instanceof Response) return agent
    if (!consents) return refuse(c, 'NotOffered')
    const mark = await consents.contribution(agent.id)
    if (mark.ok) return c.json(mark.value === null ? null : contributionView(mark.value))
    return refuse(
      c,
      mark.failure._tag === 'StorageUnavailable' ? 'StorageUnavailable' : 'NotOffered',
    )
  })

  // The contributor setting exists only on the official instance (ADR 0015).
  const contributor = async (person: string) =>
    consents
      ? consents.contributor(person)
      : { ok: true as const, value: { shown: false as const } }
  app.get('/settings/contributor', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    const setting = await contributor(c.var.person)
    return setting.ok ? c.json(setting.value) : refuse(c, 'StorageUnavailable')
  })
  app.put('/settings/contributor', async (c) => {
    const refused = await settings(c)
    if (refused) return refused
    const wanted = readContributor(await body(c))
    if (wanted === null) return refuse(c, 'InvalidRequest')
    const setting = await contributor(c.var.person)
    if (!setting.ok) return refuse(c, 'StorageUnavailable')
    if (!consents || !setting.value.shown) return refuse(c, 'NotOffered')
    const { text } = setting.value
    const at = options.now()
    const changed = wanted.on
      ? await consents.accept(c.var.person, text.id, wanted.version, at)
      : await consents.withdraw(c.var.person, text.id, at)
    if (changed.ok) return c.body(null, 204)
    if (changed.failure._tag === 'OutdatedVersion')
      return refuse(c, 'OutdatedVersion', 'The contributor text changed: read it again.')
    return refuse(
      c,
      changed.failure._tag === 'StorageUnavailable' ? 'StorageUnavailable' : 'NotOffered',
    )
  })

  /** Whether the person reads the stream, or the refusal to send instead. */
  const mayRead = async (c: Context, principal: Principal, stream: string) => {
    const allowed = await rights.canRead(principal, stream)
    if (!allowed.ok) return refuse(c, 'StorageUnavailable')
    return allowed.value ? null : refuse(c, 'Forbidden')
  }

  app.get('/streams/:stream', async (c) => {
    const stream = c.req.param('stream')
    const refused = await mayRead(c, c.var.principal, stream)
    if (refused) return refused
    const after = c.req.query('after')
    const position = after === undefined ? null : Number(after)
    if (position !== null && !(Number.isSafeInteger(position) && position >= 0))
      return refuse(c, 'InvalidRequest')
    if (position !== null) {
      const read = await log.read(stream, position, PAGE)
      if (!read.ok) return refuse(c, 'StorageUnavailable')
      if (read.value.kind === 'changes') return c.json(read.value satisfies StreamRead)
    }
    const snapshot = await log.snapshot(stream)
    if (!snapshot.ok) return refuse(c, 'StorageUnavailable')
    return c.json({ kind: 'reload', ...snapshot.value } satisfies StreamRead)
  })

  const { sockets } = options
  if (sockets) {
    app.get('/streams/:stream/socket', async (c, next) => {
      const stream = c.req.param('stream')
      const { principal } = c.var
      const refused = await mayRead(c, principal, stream)
      if (refused) return refused
      // The socket stays open long after its request: each check of the rights authenticates the
      // request again, so a revoked key, a closed session or a deactivated person stops reading.
      const upgrade = c.req.raw
      const credential = async () => {
        const found = await authenticator.authenticate(upgrade)
        if (!found.ok) return null
        return found.value !== null && ownerIdOf(found.value) === ownerIdOf(principal)
      }
      return sockets.upgradeWebSocket(() => {
        let connection: StreamConnection | null = null
        return {
          onOpen: (_event, ws) => {
            connection = sockets.server.accept(
              principal,
              stream,
              {
                send: (text) => ws.send(text),
                bufferedAmount: () => buffered(ws.raw),
                close: () => ws.close(),
              },
              credential,
            )
          },
          onMessage: (event) => {
            if (typeof event.data === 'string') connection?.receive(event.data)
          },
          onClose: () => connection?.closed(),
        }
      })(c, next)
    })
  }

  return app
}
