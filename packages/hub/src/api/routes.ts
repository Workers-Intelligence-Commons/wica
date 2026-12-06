import {
  AGENTS_RIGHT,
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  type StreamRead,
} from '@workers-intelligence-commons/wica-hub-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AgentFailure } from '../agents/port.ts'
import type { Contribution } from '../consent/port.ts'
import { within } from '../auth/port.ts'
import type { Result } from '../result.ts'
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
  readWakeLimit,
} from './bodies.ts'
import type { ApiOptions, StreamConnection } from './port.ts'
import { agentView, secretView, timerView } from './views.ts'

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
const owner = (person: string) => ({ kind: 'person' as const, id: person })

/**
 * The public API, mounted under `/api`. Every action needs a person whose credential holds the
 * `agents` right; a session in the browser holds every right.
 */
export function apiRoutes(options: ApiOptions): Hono<{ Variables: { person: string } }> {
  const { authenticator, agents, log, rights } = options
  const webhookPath = options.webhookPath ?? ((token) => `/agents/hooks/${token}`)
  const app = new Hono<{ Variables: { person: string } }>()

  app.use(async (c, next) => {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    const principal = found.value
    if (principal === null) return refuse(c, 'Unauthenticated')
    if (principal.kind !== 'person' || !within([AGENTS_RIGHT], principal.rights))
      return refuse(c, 'Forbidden')
    c.set('person', principal.personId)
    await next()
  })

  /** Answers with `view` of the value, or the refusal of the failure. */

  app.get('/agents', (c) =>
    answer(c, agents.list(c.var.person), (list) => ({ agents: list.map(agentView) })),
  )
  app.post('/agents', async (c) => {
    const request = readNewAgent(await body(c))
    if (request === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.create(c.var.person, request), agentView, 201)
  })
  app.get('/agents/:id', (c) => answer(c, agents.get(c.var.person, c.req.param('id')), agentView))
  app.patch('/agents/:id', async (c) => {
    const patch = readPatch(await body(c))
    if (patch === null) return refuse(c, 'InvalidRequest')
    const id = c.req.param('id')
    if (patch.name !== undefined) {
      const renamed = await agents.rename(c.var.person, id, patch.name)
      if (!renamed.ok) return refusal(c, renamed.failure)
    }
    if (patch.stopped !== undefined) {
      const changed = await agents.setStopped(c.var.person, id, patch.stopped)
      if (!changed.ok) return refusal(c, changed.failure)
    }
    return answer(c, agents.get(c.var.person, id), agentView)
  })
  app.get('/agents/:id/children', (c) =>
    answer(c, agents.children(c.var.person, c.req.param('id')), (list) => ({
      agents: list.map(agentView),
    })),
  )

  app.post('/agents/:id/messages', async (c) => {
    const message = readSend(await body(c))
    if (message === null) return refuse(c, 'InvalidRequest')
    const { parts, reasoning, id } = message
    return answer(c, agents.send(c.var.person, c.req.param('id'), parts, reasoning, id), nothing)
  })
  app.post('/agents/:id/decisions', async (c) => {
    const decision = readDecision(await body(c))
    if (decision === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.decide(c.var.person, c.req.param('id'), decision.callId, decision.decision),
      nothing,
    )
  })
  app.post('/agents/:id/answers', async (c) => {
    const given = readAnswer(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.answer(c.var.person, c.req.param('id'), given.callId, given.answer),
      nothing,
    )
  })
  app.post('/agents/:id/interrupt', (c) =>
    answer(c, agents.interrupt(c.var.person, c.req.param('id')), nothing),
  )
  app.post('/agents/:id/resume', (c) =>
    answer(c, agents.resume(c.var.person, c.req.param('id')), nothing),
  )

  app.get('/agents/:id/timers', (c) =>
    answer(c, agents.timers(c.var.person, c.req.param('id')), (list) => ({
      timers: list.map(timerView),
    })),
  )
  app.post('/agents/:id/timers', async (c) => {
    const timer = readTimer(await body(c))
    if (timer === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setTimer(c.var.person, c.req.param('id'), timer), timerView, 201)
  })
  app.delete('/agents/:id/timers/:timer', (c) =>
    answer(
      c,
      agents.cancelTimer(c.var.person, c.req.param('id'), c.req.param('timer')),
      (cancelled) => ({ cancelled }),
    ),
  )

  app.get('/agents/:id/memory', (c) =>
    answer(c, agents.memory(c.var.person, c.req.param('id')), (text) => ({ text })),
  )
  app.put('/agents/:id/memory', async (c) => {
    const text = readMemory(await body(c))
    if (text === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setMemory(c.var.person, c.req.param('id'), text), nothing)
  })
  app.post('/agents/:id/webhook', (c) =>
    answer(
      c,
      agents.newWebhook(c.var.person, c.req.param('id')),
      (token) => ({ token, url: new URL(webhookPath(token), c.req.url).href }),
      201,
    ),
  )
  app.put('/agents/:id/budget', async (c) => {
    const given = readCap(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setBudget(c.var.person, c.req.param('id'), given.cap), nothing)
  })
  app.put('/agents/:id/wake-limit', async (c) => {
    const given = readWakeLimit(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setWakeLimit(c.var.person, c.req.param('id'), given.daily), nothing)
  })

  app.post('/threads', async (c) => {
    const title = readTitle(await body(c))
    if (title === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.startThread(c.var.person, title), agentView, 201)
  })
  app.get('/threads', (c) =>
    answer(c, agents.searchThreads(c.var.person, c.req.query('q') ?? ''), (list) => ({
      threads: list.map(agentView),
    })),
  )
  app.post('/threads/:id/promote', async (c) => {
    const request = readNewAgent(await body(c))
    if (request === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.promoteThread(c.var.person, c.req.param('id'), request), agentView, 201)
  })

  app.get('/settings/notifications', (c) =>
    answer(c, agents.notificationSettings(c.var.person), (settings) => settings),
  )
  app.get('/settings/notification-channels', (c) =>
    c.json({ channels: agents.notificationChannels() }),
  )
  app.put('/settings/notifications', async (c) => {
    const settings = readNotificationSettings(await body(c))
    if (settings === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setNotificationSettings(c.var.person, settings), nothing)
  })
  app.get('/settings/permissions', (c) =>
    answer(c, agents.permissionRules(c.var.person), (rules) => ({ rules })),
  )
  app.put('/settings/permissions', async (c) => {
    const rules = readRules(await body(c))
    if (rules === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setPermissionRules(c.var.person, rules), nothing)
  })

  // The person's secrets: the value goes in and never comes back (ADR 0013).
  const { secrets, consents } = options
  app.get('/settings/secrets', async (c) => {
    if (!secrets) return refuse(c, 'NotOffered')
    const list = await secrets.list(owner(c.var.person))
    if (!list.ok) return refuse(c, 'StorageUnavailable')
    return c.json({ secrets: list.value.map(secretView) })
  })
  app.put('/settings/secrets/:name', async (c) => {
    if (!secrets) return refuse(c, 'NotOffered')
    const name = readSecretName(c.req.param('name'))
    const value = readSecretValue(await body(c))
    if (name === null || value === null) return refuse(c, 'InvalidRequest')
    const written = await secrets.write(
      { owner: owner(c.var.person), name },
      { kind: 'key', key: value },
    )
    if (!written.ok) return refuse(c, 'StorageUnavailable')
    return c.json(secretView(written.value))
  })
  app.delete('/settings/secrets/:name', async (c) => {
    if (!secrets) return refuse(c, 'NotOffered')
    const name = readSecretName(c.req.param('name'))
    if (name === null) return refuse(c, 'InvalidRequest')
    // Removing a secret that is not there leaves the same state: no secret of that name.
    const removed = await secrets.remove({ owner: owner(c.var.person), name })
    return removed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  // The association's texts, which every account of the official instance accepts (ADR 0015).
  app.get('/settings/consents', async (c) => {
    if (!consents) return c.json({ texts: [] })
    const pending = await consents.pending(c.var.person)
    return pending.ok ? c.json({ texts: pending.value }) : refuse(c, 'StorageUnavailable')
  })
  app.put('/settings/consents/:id', async (c) => {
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
    const id = c.req.param('id')
    const agent = await agents.get(c.var.person, id)
    if (!agent.ok) return refusal(c, agent.failure)
    if (!consents) return refuse(c, 'NotOffered')
    const marked = await consents.markContributed(id, c.var.person, options.now())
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
    const id = c.req.param('id')
    const agent = await agents.get(c.var.person, id)
    if (!agent.ok) return refusal(c, agent.failure)
    if (!consents) return refuse(c, 'NotOffered')
    const mark = await consents.contribution(id)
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
    const setting = await contributor(c.var.person)
    return setting.ok ? c.json(setting.value) : refuse(c, 'StorageUnavailable')
  })
  app.put('/settings/contributor', async (c) => {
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
  const mayRead = async (c: Context, person: string, stream: string) => {
    const allowed = await rights.canRead(person, stream)
    if (!allowed.ok) return refuse(c, 'StorageUnavailable')
    return allowed.value ? null : refuse(c, 'Forbidden')
  }

  app.get('/streams/:stream', async (c) => {
    const stream = c.req.param('stream')
    const refused = await mayRead(c, c.var.person, stream)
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
      const person = c.var.person
      const refused = await mayRead(c, person, stream)
      if (refused) return refused
      // The socket stays open long after its request: each check of the rights authenticates the
      // request again, so a revoked key, a closed session or a deactivated person stops reading.
      const upgrade = c.req.raw
      const credential = async () => {
        const found = await authenticator.authenticate(upgrade)
        if (!found.ok) return null
        const principal = found.value
        return (
          principal?.kind === 'person' &&
          principal.personId === person &&
          within([AGENTS_RIGHT], principal.rights)
        )
      }
      return sockets.upgradeWebSocket(() => {
        let connection: StreamConnection | null = null
        return {
          onOpen: (_event, ws) => {
            connection = sockets.server.accept(
              person,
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
