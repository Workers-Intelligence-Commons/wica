// The person's account, mounted under `/api/me`. Every route asks the authorization for the
// person's own settings first (ADR 0020), so a guest, an agent or a credential without the right
// goes no further.

import {
  type AccountView,
  GUEST_HEADER,
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  type ConsentAnswerView,
  type ContributionView,
  type ConversationEntry,
  type RoleName,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { journalId } from '@workers-intelligence-commons/wica-client/protocol'
import type { ChannelTarget, Conversation } from '../agents/port.ts'
import type { Principal } from '../auth/port.ts'
import { type Action, guestOwnerId, ownerIdOf, type Resource } from '../authz/port.ts'
import { FRESH_SIGN_IN_MINUTES } from './erasure.ts'
import type { AccountOptions } from './port.ts'

type Env = { Variables: { principal: Principal; person: string } }

const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    { error, ...(reason === undefined ? {} : { reason }) } satisfies ApiError,
    API_ERROR_STATUS[error] as ContentfulStatusCode,
  )

const conversationOf = (
  agent: Conversation,
  items: readonly unknown[],
  earlier: readonly (readonly unknown[])[],
) => ({
  id: agent.id,
  agent: agent.agent,
  parentId: agent.parentId,
  title: agent.title,
  instructions: agent.instructions,
  connectors: agent.connectors,
  model: agent.model,
  organizationId: agent.organizationId,
  toolMode: agent.toolMode,
  stopped: agent.stopped,
  createdAt: agent.createdAt.toISOString(),
  deletedAt: agent.deletedAt?.toISOString() ?? null,
  items,
  /** The journals the person's rewrites replaced (ADR 0033), oldest first. */
  earlierJournals: earlier,
})

/**
 * Notification settings without what proves or opens an address: an email's confirmation shows
 * only whether it is confirmed, and a browser's push subscription loses its keys.
 */
const exportedTarget = (target: ChannelTarget) => {
  if (target.channel === 'web-push') {
    const { keys: _keys, ...rest } = target
    return rest
  }
  if (target.channel !== 'email' || target.confirmation === undefined) return target
  const { confirmation, ...rest } = target
  return { ...rest, confirmed: confirmation.state === 'confirmed' }
}

export function accountRoutes(options: AccountOptions): Hono<Env> {
  const { authenticator, authorization, people, orgs, agents, now } = options
  const app = new Hono<Env>()

  app.use(async (c, next) => {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    if (found.value === null) return refuse(c, 'Unauthenticated')
    c.set('principal', found.value)
    c.set('person', ownerIdOf(found.value))
    await next()
  })

  const may = async (c: Context<Env>, action: Action, resource: Resource) => {
    const decided = await authorization.may(c.var.principal, action, resource)
    return decided.ok ? decided.value : null
  }
  /** `null` when the principal may do every action of `actions` on its own person. */
  const deny = async (c: Context<Env>, ...actions: Action[]) => {
    for (const action of actions) {
      const allowed = await may(c, action, { kind: 'person', id: c.var.person })
      if (allowed === null) return refuse(c, 'StorageUnavailable')
      if (!allowed) return refuse(c, 'Forbidden')
    }
    return null
  }

  /** The account as the person sees it, or `null` when the storage failed. */
  const account = async (c: Context<Env>): Promise<AccountView | null> => {
    const personId = c.var.person
    const [person, viewer, administrator] = await Promise.all([
      people.get(personId),
      orgs.viewer(personId),
      may(c, 'instance.administer', { kind: 'instance' }),
    ])
    if (!person.ok || !viewer.ok || administrator === null) return null
    const organizations: { id: string; name: string; role: RoleName }[] = []
    for (const [id, role] of viewer.value.organizations) {
      const organization = await orgs.organization(id)
      if (!organization.ok) return null
      organizations.push({ id, name: organization.value?.name ?? id, role })
    }
    return {
      id: personId,
      name: person.value?.name ?? '',
      administrator,
      signedInAt:
        c.var.principal.kind === 'person'
          ? (c.var.principal.signedInAt?.toISOString() ?? null)
          : null,
      setupEndedAt: person.value?.setupEndedAt?.toISOString() ?? null,
      organizations: organizations.toSorted((a, b) => a.name.localeCompare(b.name)),
    }
  }

  const answers = async (personId: string) =>
    options.consents ? options.consents.answers(personId) : ({ ok: true, value: [] } as const)
  /** The person's contributions; none on a self-hosted instance. */
  const contributions = async (personId: string) => {
    if (!options.consents) return { ok: true, value: [] } as const
    const found = await options.consents.contributions(personId)
    if (!found.ok && found.failure._tag === 'NotOfficialInstance')
      return { ok: true, value: [] } as const
    return found
  }

  app.get('/', async (c) => {
    const refused = await deny(c, 'settings.manage')
    if (refused) return refused
    const view = await account(c)
    return view ? c.json(view) : refuse(c, 'StorageUnavailable')
  })

  // Setup shows once: finishing or skipping it ends it for good, on every device.
  app.post('/setup', async (c) => {
    const refused = await deny(c, 'settings.manage')
    if (refused) return refused
    const ended = await options.people.endSetup(c.var.person, now())
    if (!ended.ok) return refuse(c, 'StorageUnavailable')
    if (!ended.value) return refuse(c, 'UnknownPerson')
    const view = await account(c)
    return view ? c.json(view) : refuse(c, 'StorageUnavailable')
  })

  // A guest who signs in keeps their conversations: the page sends the guest key it held with the
  // person's own credential, and the key is gone after.
  app.post('/guest-conversations', async (c) => {
    const refused = await deny(c, 'conversation.start')
    if (refused) return refused
    if (c.var.principal.kind !== 'person') return refuse(c, 'Forbidden')
    const key = c.req.header(GUEST_HEADER)
    if (!key) return refuse(c, 'InvalidRequest', 'Send the guest key.')
    // The key alone, as the authentication reads it, names the guest.
    const guest = await authenticator.authenticate(
      new Request(c.req.url, { headers: { [GUEST_HEADER]: key } }),
    )
    if (!guest.ok) return refuse(c, 'StorageUnavailable')
    if (guest.value?.kind !== 'guest') return refuse(c, 'Forbidden', 'This guest key is not valid.')
    const { guestId } = guest.value
    const taken = options.guestsApart
      ? await options.guestsApart.take(c.var.person, guestOwnerId(guestId))
      : await agents.takeGuestConversations(c.var.person, guestOwnerId(guestId))
    if (!taken.ok) return refuse(c, 'StorageUnavailable')
    // A key whose conversations did not move stays, so nothing of the guest is lost with it.
    if (taken.value === 0) return c.json({ conversations: 0 })
    const removed = await options.guests.delete(guestId)
    if (!removed.ok) return refuse(c, 'StorageUnavailable')
    return c.json({ conversations: taken.value })
  })

  // Deleting the account erases everything the person owns (ADR 0027). Only a sign-in of the last
  // minutes may do it, so that someone who finds an open session cannot.
  app.delete('/', async (c) => {
    const refused = await deny(c, 'settings.manage')
    if (refused) return refused
    const { principal } = c.var
    if (principal.kind !== 'person') return refuse(c, 'Forbidden')
    if (!options.erasure) return refuse(c, 'NotOffered')
    const signedInAt = principal.signedInAt?.getTime()
    if (signedInAt === undefined || now().getTime() - signedInAt > FRESH_SIGN_IN_MINUTES * 60_000)
      return refuse(
        c,
        'SignInAgain',
        `Sign in again, then delete your account within ${FRESH_SIGN_IN_MINUTES} minutes.`,
      )
    const erased = await options.erasure.eraseAccount(principal.personId)
    if (erased.ok) return c.body(null, 204)
    if (erased.failure._tag === 'LastOwner')
      return refuse(
        c,
        'LastOwner',
        'You are the only owner of an organization: give it another owner first.',
      )
    return refuse(c, 'StorageUnavailable')
  })

  app.get('/consents', async (c) => {
    const refused = await deny(c, 'settings.manage')
    if (refused) return refused
    const found = await answers(c.var.person)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    return c.json({
      answers: found.value.map((a): ConsentAnswerView => ({
        consentId: a.consentId,
        version: a.version,
        acceptedAt: a.acceptedAt.toISOString(),
      })),
    })
  })

  app.get('/contributions', async (c) => {
    const refused = await deny(c, 'settings.manage', 'conversation.see')
    if (refused) return refused
    const found = await contributions(c.var.person)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    return c.json({
      contributions: found.value.map((mark): ContributionView => ({
        conversationId: mark.conversationId,
        version: mark.version,
        contributedAt: mark.contributedAt.toISOString(),
      })),
    })
  })

  // Everything the account holds, as one file, the trash included: never a secret's value, a
  // password, a token, a key or a hash of one.
  app.get('/export', async (c) => {
    const refused = await deny(c, 'settings.manage', 'conversation.see')
    if (refused) return refused
    const personId = c.var.person
    const view = await account(c)
    if (view === null) return refuse(c, 'StorageUnavailable')
    const viewer = await orgs.viewer(personId)
    if (!viewer.ok) return refuse(c, 'StorageUnavailable')
    const [everything, notifications, rules, skills, keys, connectors, secrets, given, accepted] =
      await Promise.all([
        agents.everything(personId),
        agents.notificationSettings(personId),
        agents.permissionRules(personId),
        options.skills.ownedBy(personId),
        options.apiKeys.list(personId),
        options.connectors.visibleTo({
          personId,
          organizationIds: [...viewer.value.organizations.keys()],
        }),
        options.secrets
          ? options.secrets.list({ kind: 'person', id: personId })
          : ({ ok: true, value: [] } as const),
        contributions(personId),
        answers(personId),
      ])
    if (
      !everything.ok ||
      !notifications.ok ||
      !rules.ok ||
      !skills.ok ||
      !keys.ok ||
      !connectors.ok ||
      !secrets.ok ||
      !given.ok ||
      !accepted.ok
    )
      return refuse(c, 'StorageUnavailable')
    const conversations = []
    for (const agent of everything.value) {
      const journals = []
      for (let n = 0; n <= agent.rewrites; n++) {
        const read = await options.log.snapshot(options.conversationStream(journalId(agent.id, n)))
        if (!read.ok) return refuse(c, 'StorageUnavailable')
        journals.push(
          read.value.entries
            .map((entry) => entry.value as ConversationEntry)
            .toSorted((a, b) => a.seq - b.seq)
            .map((entry) => entry.item),
        )
      }
      conversations.push(conversationOf(agent, journals.at(-1) ?? [], journals.slice(0, -1)))
    }

    const { confirmationsSent: _sent, ...kept } = notifications.value
    const notificationSettings = { ...kept, targets: kept.targets.map(exportedTarget) }
    const at = now()
    const file = {
      exportedAt: at.toISOString(),
      account: view,
      consents: accepted.value.map((a) => ({ ...a, acceptedAt: a.acceptedAt.toISOString() })),
      contributions: given.value.map((mark) => ({
        conversationId: mark.conversationId,
        version: mark.version,
        contributedAt: mark.contributedAt.toISOString(),
      })),
      conversations,
      notificationSettings,
      permissionRules: rules.value,
      skills: skills.value.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        body: skill.body,
        visibility: skill.placement.visibility,
        createdAt: skill.createdAt.toISOString(),
        updatedAt: skill.updatedAt.toISOString(),
      })),
      apiKeys: keys.value.map((key) => ({ ...key, createdAt: key.createdAt.toISOString() })),
      connectors: connectors.value
        .filter(
          ({ placement: { owner } }) => owner.kind === 'person' && owner.personId === personId,
        )
        .map((it) => ({
          id: it.id,
          name: it.name,
          url: it.url,
          catalogId: it.catalogId,
          visibility: it.placement.visibility,
          accounts: it.accounts.map((one) => ({
            id: one.id,
            label: one.label,
            auth: one.auth,
            status: one.status,
            createdAt: one.createdAt.toISOString(),
          })),
          createdAt: it.createdAt.toISOString(),
        })),
      secrets: secrets.value.map((secret) => ({
        name: secret.name,
        kind: secret.kind,
        createdAt: secret.createdAt.toISOString(),
        updatedAt: secret.updatedAt.toISOString(),
      })),
    }
    c.header(
      'content-disposition',
      `attachment; filename="wica-${at.toISOString().slice(0, 10)}.json"`,
    )
    return c.json(file)
  })

  return app
}
