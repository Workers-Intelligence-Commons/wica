import {
  type AgentResourcesView,
  interfacePages,
  type StreamRead,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import { type AgentFailure, type Conversation, conversationResource } from '../agents/port.ts'
import type { Principal } from '../auth/port.ts'
import {
  type Action,
  authenticated,
  type AuthorizedEnv,
  gate,
  type Grants,
  ownerIdOf,
  refuse,
  type Resource,
} from '../authz/port.ts'
import type { Contribution } from '../consent/port.ts'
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
  readConversationPatch,
  readEdit,
  readPatch,
  readRestore,
  readRules,
  readSend,
  readTimer,
  readNewConversation,
  readToolAnswer,
  readWakeLimit,
} from './bodies.ts'
import type { ApiOptions, StreamConnection } from './port.ts'
import { agentView, conversationView, notificationSettingsView, timerView } from './views.ts'

/** Changes one HTTP read returns at most; a reader asks again from the last one. */
const PAGE = 500

/** The API's refusal for a failure of the agents module. Someone else's conversation looks unknown. */
function refusal(c: Context, failure: AgentFailure) {
  switch (failure._tag) {
    case 'Forbidden':
      return refuse(c, 'UnknownConversation')
    case 'InvalidTimer':
    case 'InvalidLimit':
    case 'NotOffered':
    case 'DailyLimitReached':
      return refuse(c, failure._tag, failure.reason)
    case 'NameTaken':
      return refuse(c, 'NameTaken', `You already have an agent named "${failure.name}".`)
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

type Env = AuthorizedEnv

/**
 * The public API, mounted under `/api`. Every route asks the authorization before it acts, as the
 * request's principal: a person, an agent, or a guest, which reaches only its own conversations.
 */
export function apiRoutes(options: ApiOptions): Hono<Env> {
  const { authenticator, authorization, agents, log, rights } = options
  const webhookPath = options.webhookPath ?? ((token) => `/agents/hooks/${token}`)
  const notificationsPage = options.notificationsPage ?? interfacePages.notifications
  const app = new Hono<Env>()
  app.use(authenticated(authenticator))
  const { deny, may } = gate(authorization, options.orgs)
  /** What the request's person owns as a whole: their settings, lists and new agents. */
  const self = (c: Context<Env>): Resource => ({ kind: 'person', id: c.var.person })

  /**
   * The conversation of the route's `:id` once the principal may do `action` on it, or the
   * refusal: one it may not even see looks unknown. With `agentOnly`, a conversation without
   * agent is refused with `NotAnAgent`.
   */
  const reach = async (
    c: Context<Env>,
    action: Action,
    agentOnly = false,
  ): Promise<Conversation | Response> => {
    const found = await agents.find(c.req.param('id') ?? '')
    if (!found.ok) return refusal(c, found.failure)
    const conversation = found.value
    if (conversation === null) return refuse(c, 'UnknownConversation')
    const resource = conversationResource(conversation)
    const seen = await may(c, 'conversation.see', resource)
    if (seen === null) return refuse(c, 'StorageUnavailable')
    if (!seen) return refuse(c, 'UnknownConversation')
    if (agentOnly && conversation.agent === null) return refuse(c, 'NotAnAgent')
    if (action === 'conversation.see') return conversation
    return (await deny(c, action, resource)) ?? conversation
  }
  /** The agent of the route's `:id`, as `reach` gives it. */
  const reachAgent = (c: Context<Env>, action: Action) => reach(c, action, true)

  app.get('/agents', async (c) => {
    const refused = await deny(c, 'conversation.see', self(c))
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
    const agent = await reachAgent(c, 'conversation.see')
    if (agent instanceof Response) return agent
    return c.json(agentView(agent))
  })
  app.patch('/agents/:id', async (c) => {
    const agent = await reachAgent(c, 'conversation.manage')
    if (agent instanceof Response) return agent
    const patch = readPatch(await body(c))
    if (patch === null) return refuse(c, 'InvalidRequest')
    const changed = await change(c, agent, { title: patch.name, stopped: patch.stopped })
    if (changed) return changed
    const grants: Partial<Grants> = {
      ...(patch.connectors === undefined ? {} : { connector: patch.connectors }),
      ...(patch.machines === undefined ? {} : { machine: patch.machines }),
      ...(patch.skills === undefined ? {} : { skill: patch.skills }),
      ...(patch.models === undefined ? {} : { model: patch.models }),
    }
    if (Object.keys(grants).length > 0) {
      // What an agent gets is chosen by whoever manages it (ADR 0040).
      const refused = await deny(c, 'agent.manage', conversationResource(agent))
      if (refused) return refused
      const set = await agents.setGrants(agent.owner, agent.id, grants)
      if (!set.ok) return refusal(c, set.failure)
    }
    return answer(c, agents.get(agent.owner, agent.id), agentView)
  })
  // What the agent's person may give it of each kind, beside the Connectors (ADR 0040).
  app.get('/agents/:id/resources', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const found = await options.grantable(agent.owner)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    return c.json(found.value satisfies AgentResourcesView)
  })
  // The agent's own rules on its tool calls, which can only be stricter than its person's.
  app.get('/agents/:id/permissions', async (c) => {
    const agent = await reachAgent(c, 'conversation.see')
    if (agent instanceof Response) return agent
    return c.json({ rules: agent.rules })
  })
  app.put('/agents/:id/permissions', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const rules = readRules(await body(c))
    if (rules === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setRules(agent.owner, agent.id, rules), nothing)
  })
  app.get('/agents/:id/children', async (c) => {
    const agent = await reachAgent(c, 'conversation.see')
    if (agent instanceof Response) return agent
    return answer(c, agents.children(agent.owner, agent.id), (list) => ({
      agents: list.map(agentView),
    }))
  })

  /** Renames or stops a conversation; `null` once done, or the refusal. */
  const change = async (
    c: Context<Env>,
    conversation: Conversation,
    patch: { readonly title?: string | undefined; readonly stopped?: boolean | undefined },
  ) => {
    const { owner: person, id } = conversation
    if (patch.title !== undefined) {
      const renamed = await agents.rename(person, id, patch.title)
      if (!renamed.ok) return refusal(c, renamed.failure)
    }
    if (patch.stopped !== undefined) {
      const changed = await agents.setStopped(person, id, patch.stopped)
      if (!changed.ok) return refusal(c, changed.failure)
    }
    return null
  }

  /**
   * A message counts toward the daily count the rules give its principal, such as a guest's
   * (ADR 0040); `null` when it may send it.
   */
  const counted = async (c: Context<Env>) => {
    const { dailyMessages } = authorization.limits(c.var.principal)
    if (dailyMessages === null) return null
    if (!options.countMessage) return refuse(c, 'DailyLimitReached')
    const room = await options.countMessage(c.var.person, dailyMessages, c.req.raw)
    if (!room.ok) return refuse(c, 'StorageUnavailable')
    return room.value ? null : refuse(c, 'DailyLimitReached', 'Come back tomorrow, or sign in.')
  }

  /** A refusal when a message names a model no access of the conversation's payer reaches. */
  const unreachable = async (c: Context<Env>, conversation: Conversation, model?: string) => {
    if (model === undefined) return null
    const reached = await options.models.reaches(conversation, model)
    if (!reached.ok) return refuse(c, 'StorageUnavailable')
    if (!reached.value)
      return refuse(c, 'NotOffered', 'No access you have reaches this model: pick another one.')
    return null
  }

  // Every conversation, with an agent or none, takes the same actions (ADR 0023).
  app.post('/conversations', async (c) => {
    const refused = await deny(c, 'conversation.start', self(c))
    if (refused) return refused
    const started = readNewConversation(await body(c))
    if (started === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.startConversation(c.var.person, started.title, started.organizationId),
      conversationView,
      201,
    )
  })
  app.get('/conversations', async (c) => {
    const refused = await deny(c, 'conversation.see', self(c))
    if (refused) return refused
    return answer(c, agents.searchConversations(c.var.person, c.req.query('q') ?? ''), (list) => ({
      conversations: list.map(conversationView),
    }))
  })
  app.get('/conversations/:id', async (c) => {
    const conversation = await reach(c, 'conversation.see')
    if (conversation instanceof Response) return conversation
    return c.json(conversationView(conversation))
  })
  app.patch('/conversations/:id', async (c) => {
    const conversation = await reach(c, 'conversation.manage')
    if (conversation instanceof Response) return conversation
    const patch = readConversationPatch(await body(c))
    if (patch === null) return refuse(c, 'InvalidRequest')
    const changed = await change(c, conversation, patch)
    if (changed) return changed
    return answer(c, agents.get(conversation.owner, conversation.id), conversationView)
  })
  app.put('/conversations/:id/agent', async (c) => {
    const conversation = await reach(c, 'conversation.manage')
    if (conversation instanceof Response) return conversation
    const refused = await deny(c, 'agent.create', { kind: 'person', id: conversation.owner })
    if (refused) return refused
    const request = readNewAgent(await body(c))
    if (request === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.giveAgent(conversation.owner, conversation.id, request), agentView)
  })
  // Editing a message or making a reply again rewrites the conversation in place (ADR 0033).
  app.post('/conversations/:id/rewrite', async (c) => {
    const conversation = await reach(c, 'conversation.talk')
    if (conversation instanceof Response) return conversation
    const edit = readEdit(await body(c))
    if (edit === null) return refuse(c, 'InvalidRequest')
    const unreached = await unreachable(c, conversation, edit.model)
    if (unreached) return unreached
    const limited = await counted(c)
    if (limited) return limited
    const { itemId, parts, reasoning, id, model } = edit
    return answer(
      c,
      agents.rewrite(conversation.owner, conversation.id, {
        itemId,
        ...(parts === undefined ? {} : { parts }),
        ...(reasoning === undefined ? {} : { reasoning }),
        ...(model === undefined ? {} : { model }),
        ...(id === undefined ? {} : { actionId: id }),
      }),
      conversationView,
    )
  })
  // Deleting puts a conversation, with an agent or none, in the trash, where Wica erases it after
  // 30 days unless the person restores it (ADR 0027).
  app.delete('/conversations/:id', async (c) => {
    const conversation = await reach(c, 'conversation.manage')
    if (conversation instanceof Response) return conversation
    return answer(c, agents.trash(conversation.owner, conversation.id), conversationView)
  })
  app.get('/trash', async (c) => {
    const refused = await deny(c, 'conversation.see', self(c))
    if (refused) return refused
    return answer(c, agents.trashed(c.var.person), (list) => ({
      conversations: list.map(conversationView),
    }))
  })
  app.post('/trash/:id/restore', async (c) => {
    const conversation = await reach(c, 'conversation.manage')
    if (conversation instanceof Response) return conversation
    const restore = readRestore(await body(c))
    if (restore === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.restore(conversation.owner, conversation.id, restore.name),
      conversationView,
    )
  })

  app.delete('/trash/:id', async (c) => {
    const conversation = await reach(c, 'conversation.manage')
    if (conversation instanceof Response) return conversation
    return answer(c, agents.erase(conversation.owner, conversation.id), nothing)
  })
  app.post('/conversations/:id/messages', async (c) => {
    const conversation = await reach(c, 'conversation.talk')
    if (conversation instanceof Response) return conversation
    const message = readSend(await body(c))
    if (message === null) return refuse(c, 'InvalidRequest')
    const unreached = await unreachable(c, conversation, message.model)
    if (unreached) return unreached
    const limited = await counted(c)
    if (limited) return limited
    const { parts, reasoning, id, model } = message
    return answer(
      c,
      agents.send(conversation.owner, conversation.id, parts, { reasoning, actionId: id, model }),
      nothing,
    )
  })
  app.post('/conversations/:id/decisions', async (c) => {
    const conversation = await reach(c, 'conversation.talk')
    if (conversation instanceof Response) return conversation
    const decision = readDecision(await body(c))
    if (decision === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.decide(conversation.owner, conversation.id, decision.callId, decision.decision),
      nothing,
    )
  })
  app.post('/conversations/:id/answers', async (c) => {
    const conversation = await reach(c, 'conversation.talk')
    if (conversation instanceof Response) return conversation
    const given = readAnswer(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.answer(conversation.owner, conversation.id, given.callId, given.answer),
      nothing,
    )
  })
  app.post('/conversations/:id/tool-answers', async (c) => {
    const conversation = await reach(c, 'conversation.talk')
    if (conversation instanceof Response) return conversation
    const given = readToolAnswer(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(
      c,
      agents.answerTool(conversation.owner, conversation.id, given.callId, given.answer),
      nothing,
    )
  })
  app.post('/conversations/:id/interrupt', async (c) => {
    const conversation = await reach(c, 'conversation.talk')
    if (conversation instanceof Response) return conversation
    return answer(c, agents.interrupt(conversation.owner, conversation.id), nothing)
  })
  app.post('/conversations/:id/resume', async (c) => {
    const conversation = await reach(c, 'conversation.talk')
    if (conversation instanceof Response) return conversation
    return answer(c, agents.resume(conversation.owner, conversation.id), nothing)
  })

  app.get('/agents/:id/timers', async (c) => {
    const agent = await reachAgent(c, 'conversation.see')
    if (agent instanceof Response) return agent
    return answer(c, agents.timers(agent.owner, agent.id), (list) => ({
      timers: list.map(timerView),
    }))
  })
  app.post('/agents/:id/timers', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const timer = readTimer(await body(c))
    if (timer === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setTimer(agent.owner, agent.id, timer), timerView, 201)
  })
  app.delete('/agents/:id/timers/:timer', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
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
    const agent = await reachAgent(c, 'conversation.see')
    if (agent instanceof Response) return agent
    return answer(c, agents.memory(agent.owner, agent.id), (text) => ({ text }))
  })
  app.put('/agents/:id/memory', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const text = readMemory(await body(c))
    if (text === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setMemory(agent.owner, agent.id, text), nothing)
  })
  app.post('/agents/:id/webhook', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
    if (agent instanceof Response) return agent
    return answer(
      c,
      agents.newWebhook(agent.owner, agent.id),
      (token) => ({ token, url: new URL(webhookPath(token), c.req.url).href }),
      201,
    )
  })
  app.put('/agents/:id/budget', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const given = readCap(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setBudget(agent.owner, agent.id, given.cap), nothing)
  })
  app.put('/agents/:id/wake-limit', async (c) => {
    const agent = await reachAgent(c, 'agent.manage')
    if (agent instanceof Response) return agent
    const given = readWakeLimit(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    return answer(c, agents.setWakeLimit(agent.owner, agent.id, given.daily), nothing)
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
        `${notificationsPage}?confirmed=${encodeURIComponent(confirmed.value)}`,
        303,
      )
    if (confirmed.failure._tag === 'UnknownConfirmation')
      return c.redirect(`${notificationsPage}?error=UnknownConfirmation`, 303)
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

  const { consents } = options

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

  // A person who contributes gives a conversation, with an agent or none, to the commons.
  app.put('/conversations/:id/contribution', async (c) => {
    const agent = await reach(c, 'conversation.manage')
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
  app.get('/conversations/:id/contribution', async (c) => {
    const agent = await reach(c, 'conversation.see')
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
