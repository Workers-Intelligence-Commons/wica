// The services of Wica (ADR 0056), composed once from each module's, with the rules on tool calls
// they answer to and the callers they know. Both the HTTP routes and the agents' tools reach this
// one composition, so nothing a person can do is written twice.

import { type Item, replay } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import { createErasure, type Erasure } from './account/erasure.ts'
import { adminServices } from './admin/services.ts'
import { settingServices } from './settings/services.ts'
import { accountServices } from './account/services.ts'
import { readRules } from './agents/bodies.ts'
import { grantable } from './agents/grantable.ts'
import { filesIn } from './agents/files.ts'
import { reachAgentOf, readableBy, reachOf } from './agents/reach.ts'
import { PAGE_MAX } from './agents/tools.ts'
import { agentServices } from './agents/services.ts'
import { knownTo, shownLog, sightOf } from './agents/shown.ts'
import { shownBytes } from './files/shown.ts'
import { createAuthenticator } from './auth/authenticator.ts'
import { clientName } from './auth/port.ts'
import { authServices } from './auth/services.ts'
import { hashToken } from './auth/tokens.ts'
import { ruleServices } from './authz/rule-services.ts'
import { consentServices } from './consent/services.ts'
import { modelServices } from './models/services.ts'
import { createQuotas } from './quotas/quotas.ts'
import { type Conversation, currentJournal } from './agents/port.ts'
import { asAgent, cascade, guestIdOf, isGuest, type Principal, rightsOf } from './authz/port.ts'
import { connectorServices } from './connectors/services.ts'
import { PAGE_MESSAGE_MAX, pageServices } from './connectors/pages.ts'
import { connectorSignIn } from './connectors/sign-in.ts'
import { closedTerminal } from './machines/this-computer.ts'
import { machineServices } from './machines/services.ts'
import { MACHINES_SERVER } from './machines/tools.ts'
import { ownerKey } from './orgs/port.ts'
import { ok } from './result.ts'
import { skillServices } from './skills/services.ts'
import { noteServices } from './notes/services.ts'
import { shelfServices } from './shelf/services.ts'
import {
  type CallKey,
  type CallRecord,
  type Caller,
  quoted,
  quotedAmong,
  Refusal,
  type Service,
  type Services,
} from './services/port.ts'
import { requestServices } from './services/requests.ts'
import { createServices } from './services/services.ts'
import { servicePermission, waitingCall } from './services/tools.ts'
import type { WicaOptions } from './options.ts'
import { GUEST_FINGERPRINT_HEADER } from '@workers-intelligence-commons/wica-client/api'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'

const AGENT = 'agent:'

/** Who calls, for the calls of a conversation's agent. */
export const agentCaller = (conversationId: string): string => `${AGENT}${conversationId}`
/** The conversation of `caller`, or `null` for a program. */
export const conversationOfCaller = (caller: string): string | null =>
  caller.startsWith(AGENT) ? caller.slice(AGENT.length) : null

const CHECK = 'check:'

/** Who calls, for the calls of the script of an agent's check (ADR 0076). */
export const checkCaller = (agentId: string, checkId: string): string =>
  `${CHECK}${agentId}:${checkId}`
/** The agent and the check of `caller`, or `null` when no check calls. */
export function checkOfCaller(caller: string): { agentId: string; checkId: string } | null {
  if (!caller.startsWith(CHECK)) return null
  // The identifier of a conversation may hold a colon, and that of a check holds none.
  const end = caller.lastIndexOf(':')
  return { agentId: caller.slice(CHECK.length, end), checkId: caller.slice(end + 1) }
}

/** The script of a check as it calls a service: its agent, whose rights and rules are its own. */
export const callerOfCheck = (
  agent: Conversation,
  checkId: string,
  callId: string,
  trust: 'known' | 'untrusted',
): Caller => ({
  ...callerOfAgent(agent, callId, async () => trust),
  caller: checkCaller(agent.id, checkId),
})

/** A conversation's agent as it calls a service, with the trust of what woke it. */
export const callerOfAgent = (
  agent: Conversation,
  callId: string,
  trust: Caller['asked']['trust'],
): Caller => ({
  caller: agentCaller(agent.id),
  callId,
  principal: asAgent(agent),
  asked: {
    conversationId: agent.id,
    organizationId: agent.organizationId,
    rules: agent.rules,
    trust,
  },
})

/** The trust of what triggered the turn under way, read from the conversation's journal. */
export const trustIn =
  (
    journal: { readonly read: (id: string) => Promise<Parameters<typeof replay>[0]> },
    agent: Conversation,
  ): Caller['asked']['trust'] =>
  async () =>
    replay(await journal.read(currentJournal(agent))).trust

const programCaller = (person: string, program: string) => `program:${person}:${program}`

/**
 * A program the person connected, as it calls a service: the rules of the person and above apply
 * to it. Nothing says who wrote what it sends, so no rule takes it for the person's own words.
 */
export const callerOfProgram = (principal: Principal, callId: string): Caller => {
  const program = principal.kind === 'person' ? principal.program : undefined
  const caller = programCaller(principal.personId, program ?? 'unknown')
  return {
    caller,
    callId,
    principal,
    asked: {
      conversationId: caller,
      organizationId: null,
      rules: [],
      trust: async () => 'known',
    },
  }
}

/** Erasing an account reaches each person's conversations, so only where they live here. */
export function erasureOf({
  ports,
  auth,
  agents,
  machines,
  eraseConversations,
}: WicaOptions): Erasure | undefined {
  if (!agents) return undefined
  return createErasure({
    agents: eraseConversations ? { eraseOwner: eraseConversations } : agents.agents,
    people: ports.auth.people,
    methods: auth.mode.kind === 'sign-in' ? auth.mode.methods : [],
    orgs: ports.orgs,
    skills: ports.skills,
    connectors: ports.connectors,
    secrets: ports.secrets,
    machines: ports.machines,
    ...(machines ? { disconnect: (id: string) => machines.links.disconnect(id) } : {}),
    models: ports.models,
    quotas: createQuotas(ports.quotas, { period: { kind: 'month' }, dailyWakes: () => 0 }),
    consents: ports.consent,
    calls: ports.calls,
  })
}

/**
 * The keys a limited person's message counts under: the person, such as a guest by its key, and
 * its browser, named by the hash of the fingerprint the page sends and the request's network
 * address, when either is known.
 */
async function messageKeys(
  personId: string,
  request: Request | undefined,
  clientAddress: ((request: Request) => string | undefined) | undefined,
): Promise<string[]> {
  const own = isGuest(personId) ? `guest:${guestIdOf(personId)}` : `person:${personId}`
  if (!request) return [own]
  const fingerprint = request.headers.get(GUEST_FINGERPRINT_HEADER)?.trim().slice(0, 512) ?? ''
  const address = clientAddress?.(request)?.trim() ?? ''
  if (fingerprint === '' && address === '') return [own]
  return [own, `browser:${await hashToken(`${fingerprint}|${address}`)}`]
}

/** The values of the secrets each person may use, which Wica hides in what calls show (ADR 0060). */
export const knownOf = ({ secrets, ports }: Pick<WicaOptions, 'secrets' | 'ports'>) =>
  knownTo({ secrets, orgs: ports.orgs, authorization: ports.authorization })

/** The streams' log as readers outside Wica read it, without what Wica hides in calls. */
export const shownOf = (options: WicaOptions, agents: NonNullable<WicaOptions['agents']>) =>
  shownLog(agents.log, { find: (id) => agents.agents.find(id), knownTo: knownOf(options) })

/** What a Wica without Connector pages reaches: no account, so it shows and passes on nothing. */
const NO_PAGES: NonNullable<NonNullable<WicaOptions['connectors']>['pages']> = {
  connectors: { appsOf: async () => null },
  decide: async () => null,
  isPublic: () => false,
}

/** The items of a journal, as the streams' log holds them; `null` when it did not answer. */
const itemsIn = (agents: NonNullable<WicaOptions['agents']>) => async (journal: string) => {
  const entries = await agents.log.snapshot(conversationStream(journal))
  if (!entries.ok) return null
  return entries.value.entries
    .map(({ value }) => value as unknown as { seq: number; item: Item })
    .toSorted((a, b) => a.seq - b.seq)
    .map(({ item }) => item)
}

/** The services of the pages of Connectors (ADR 0059), over the conversations' journals. */
function pagesOf(options: WicaOptions, agents: NonNullable<WicaOptions['agents']>) {
  const rights = rightsOf(options.ports.authorization, options.ports.orgs)
  return pageServices({
    ...(options.connectors?.pages ?? NO_PAGES),
    conversationOf: (call, id, action) =>
      reachOf(agents.agents, rights)(call.principal, id, action),
    itemsOf: itemsIn(agents),
    own: options.interfaceAddress === undefined ? [] : [options.interfaceAddress],
    async message(conversation, callId, text, key) {
      const sent = await agents.agents.pageMessage(conversation.id, callId, text, key)
      return sent.ok
    },
    now: options.now,
  })
}

export function wicaServices(options: WicaOptions): Services {
  const { ports, auth, agents, machines, now, secrets, connectors } = options
  const { authorization, orgs } = ports
  const rights = rightsOf(authorization, orgs)
  const newId = agents?.newId ?? (() => crypto.randomUUID())
  // Setting a cap and forgetting a node need neither the period nor the wake-ups' default.
  const quotas = createQuotas(ports.quotas, { period: { kind: 'month' }, dailyWakes: () => 0 })
  const methods = auth.mode.kind === 'sign-in' ? auth.mode.methods : []
  // Wica's own accounts, when they send no email: their admins set forgotten passwords.
  const passwords = () =>
    methods.find((it) => it.setPassword !== undefined && it.emailLinks !== true)
  const erasure = erasureOf(options)
  const known = knownOf(options)

  /** Wakes the agent whose call the person answered; a program asks again by itself. */
  const wake = async (person: string, { caller, callId }: CallKey) => {
    const check = checkOfCaller(caller)
    if (check !== null) {
      await agents?.agents.checkAnswered(person, check.agentId, check.checkId)
      return
    }
    const conversation = conversationOfCaller(caller)
    if (conversation !== null) await agents?.agents.answerTool(person, conversation, callId, {})
  }

  /** A program of the person, its name alone and in words; `null` when Wica no longer knows it. */
  const programOf = async (person: string, program: string) => {
    if (program.startsWith('key:')) {
      const keys = await ports.auth.apiKeys.list(person)
      if (!keys.ok) return new Refusal('StorageUnavailable')
      const key = keys.value.find(({ id }) => `key:${id}` === program)
      return key === undefined
        ? null
        : { name: key.name, said: `the key ${quotedAmong(key, keys.value)}` }
    }
    const client = await ports.auth.oauth.client(program.replace(/^client:/u, ''))
    if (!client.ok) return new Refusal('StorageUnavailable')
    if (client.value === null) return null
    // A program names itself, so where its sign-in goes back to tells two of one name apart.
    const name = clientName(client.value)
    const [back] = client.value.redirectUris
    const host = back !== undefined && URL.canParse(back) ? new URL(back).host : ''
    return { name, said: `the program ${quoted(name)}${host === '' ? '' : ` at ${host}`}` }
  }
  const programName = async (person: string, program: string) => {
    const found = await programOf(person, program)
    return found === null || found instanceof Refusal ? found : found.name
  }

  /** The caller of a kept call with its rights of now; `null` when it is gone. */
  const callerOf = async (record: CallRecord): Promise<Caller | null> => {
    const { caller, callId, person } = record
    const conversation = conversationOfCaller(caller)
    if (conversation !== null) {
      const found = await agents?.agents.find(conversation)
      return found?.ok && found.value?.owner === person
        ? callerOfAgent(found.value, callId, async () => 'known')
        : null
    }
    const check = checkOfCaller(caller)
    if (check !== null) {
      const found = await agents?.agents.find(check.agentId)
      const kept = await agents?.agents.checks(person, check.agentId)
      const own = kept?.ok ? kept.value.find(({ id }) => id === check.checkId) : undefined
      return found?.ok && found.value?.owner === person && own
        ? callerOfCheck(found.value, own.id, callId, own.trust)
        : null
    }
    const program = caller.slice(programCaller(person, '').length)
    const credential = program.startsWith('key:') ? 'api-key' : 'oauth'
    if (credential === 'api-key') {
      const keys = await ports.auth.apiKeys.list(person)
      const key = keys.ok ? keys.value.find(({ id }) => `key:${id}` === program) : undefined
      if (!key || (key.expiresAt !== null && key.expiresAt <= now())) return null
    }
    return callerOfProgram(
      { kind: 'person', personId: person, credential, program, rights: record.rights ?? [] },
      callId,
    )
  }

  const all: Service[] = [
    ...adminServices({
      authorization,
      orgs,
      quotas,
      now,
      people: ports.auth.people,
      sessions: ports.auth.sessions,
      signUp: ports.auth.signUp,
      passwords,
      ...(erasure ? { erasure } : {}),
    }),
    ...(options.administration
      ? settingServices({
          authorization,
          orgs,
          administration: options.administration,
          now,
          newId,
        })
      : []),
    ...authServices({
      stores: ports.auth,
      methods,
      rights,
      now,
      ...(agents ? { rules: agents.agents } : {}),
    }),
    ...ruleServices({
      rights,
      rules: ports.rules,
      orgs,
      async programSaid(person, program) {
        const found = await programOf(person, program)
        return found === null || found instanceof Refusal ? found : found.said
      },
      readRules,
      now,
      ...(agents
        ? {
            agents: agents.agents,
            agentOf: (call, id, action) =>
              reachAgentOf(reachOf(agents.agents, rights))(call.principal, id, action),
          }
        : {}),
    }),
  ]
  if (machines)
    all.push(
      ...machineServices({
        authorization,
        orgs,
        store: ports.machines,
        links: machines.links,
        suites: machines.suites,
        ...(machines.endpoints ? { endpoints: machines.endpoints } : {}),
        ...(machines.computer ? { computer: machines.computer } : {}),
        now,
        newId,
      }),
    )
  if (agents)
    all.push(
      ...skillServices({ authorization, store: ports.skills, orgs, now, newId }),
      ...noteServices({
        authorization,
        store: ports.notes,
        orgs,
        now,
        async conversation(id) {
          const found = await agents.agents.find(id)
          return found.ok ? found.value : null
        },
        async agentsOf(personId) {
          const found = await agents.agents.list(personId)
          return found.ok ? found.value.filter((a) => a.agent !== null && a.deletedAt === null) : []
        },
        journalOf: currentJournal,
      }),
      ...connectorServices({
        authorization,
        store: ports.connectors,
        orgs,
        now,
        newId,
        reservedNames: [MACHINES_SERVER],
        async agentName(id) {
          const found = await agents.agents.find(id)
          return found.ok && found.value?.agent ? found.value.title : null
        },
        ...(connectors?.allow ? { allow: connectors.allow } : {}),
        ...(connectors?.machines ? { machines: connectors.machines } : {}),
        ...(connectors?.clients ? { clients: connectors.clients } : {}),
        ...(secrets
          ? {
              secrets,
              signIn: connectorSignIn({
                store: ports.connectors,
                secrets,
                clients: connectors?.clients ?? (() => ({})),
                now,
                ...(connectors?.fetch ? { fetch: connectors.fetch } : {}),
                ...(connectors?.machines ? { machines: connectors.machines } : {}),
              }),
            }
          : {}),
      }),
    )
  if (agents)
    all.push(
      ...accountServices({
        authenticator: createAuthenticator(ports.auth, now, auth.mode.kind === 'single-person'),
        authorization,
        people: ports.auth.people,
        orgs,
        agents: agents.agents,
        guests: ports.auth.guests,
        ...(options.guestsApart ? { guestsApart: options.guestsApart } : {}),
        // The export leaves Wica too, so it reads what every other reader reads (ADR 0060).
        log: shownOf(options, agents),
        files: agents.files,
        shelf: agents.shelf,
        async shownFiles(personId) {
          const values = await known(personId)
          return values.ok
            ? ok((file, bytes) => shownBytes(file, bytes, values.value).body)
            : values
        },
        skills: ports.skills,
        apiKeys: ports.auth.apiKeys,
        connectors: ports.connectors,
        conversationStream,
        now,
        ...(erasure ? { erasure } : {}),
        ...(secrets ? { secrets } : {}),
        ...(options.consents ? { consents: options.consents } : {}),
      }),
      ...pagesOf(options, agents),
      ...shelfServices({
        shelf: agents.shelf,
        files: agents.files,
        conversationOf: (call, id, action) =>
          reachOf(agents.agents, rights)(call.principal, id, action),
        itemsOf: itemsIn(agents),
        async message(conversationId, { callId, name }, text, key) {
          const sent = await agents.agents.pageMessage(conversationId, callId, text, key, name)
          return sent.ok
        },
        readableBy,
        filesIn,
        pageMax: PAGE_MAX,
        messageMax: PAGE_MESSAGE_MAX,
      }),
      ...consentServices({
        ...(options.consents ? { consents: options.consents } : {}),
        now,
      }),
      ...modelServices({
        authorization,
        access: agents.models,
        orgs,
        // What waited for this provider goes on by itself, in the conversation it waits in.
        async connected(person, owner, provider) {
          const waiting = await ports.calls.waiting(person)
          if (!waiting.ok) return
          const id = owner.kind === 'organization' ? owner.organizationId : ''
          for (const { wait, ...key } of waiting.value)
            if (
              wait?.for === 'model-sign-in' &&
              wait.provider === provider &&
              wait.owner.kind === owner.kind &&
              wait.owner.id === id
            )
              await wake(person, key)
        },
      }),
      ...agentServices({
        authorization,
        orgs,
        agents: agents.agents,
        models: agents.models,
        log: shownOf(options, agents),
        sight: sightOf({ log: agents.log, knownTo: known }),
        now,
        grantable: grantable({
          authorization,
          orgs,
          machines: ports.machines,
          skills: ports.skills,
          connectors: ports.connectors,
          models: agents.models,
        }),
        programName,
        async decided(principal, conversationId, callId, decision, origin) {
          const key = { caller: agentCaller(conversationId), callId }
          let kept = await ports.calls.get(key)
          if (kept.ok && kept.value === null) {
            // Wica kept no call before its tools were services, so one that waited since then is
            // kept now, as the person answers it: they are not asked again when it runs.
            const found = await agents.agents.find(conversationId)
            if (!found.ok || found.value === null) return new Refusal('StorageUnavailable')
            const entries = await agents.log.snapshot(
              conversationStream(currentJournal(found.value)),
            )
            if (!entries.ok) return new Refusal('StorageUnavailable')
            const waiting = waitingCall(
              entries.value.entries
                .map(({ value }) => value as unknown as { seq: number; item: Item })
                .toSorted((a, b) => a.seq - b.seq)
                .map(({ item }) => item),
              conversationId,
              callId,
            )
            if (waiting !== null) {
              const caller = callerOfAgent(found.value, callId, async () => waiting.trust)
              await servicePermission(services, caller, waiting)
              kept = await ports.calls.get(key)
            }
          }
          if (!kept.ok) return new Refusal('StorageUnavailable')
          return kept.value === null ? null : services.decide(principal, key, decision, origin)
        },
        answerableInWords: (conversationId, callId, changes) =>
          services.answerableInWords({ caller: agentCaller(conversationId), callId }, changes),
        async countMessage(personId, limit, request) {
          const day = now().toISOString().slice(0, 10)
          // The counts of earlier days are of no use any more. Forgetting them can fail and be done
          // at the next message: the count of today does not depend on it.
          await ports.auth.guests.forgetCountsBefore(day)
          const counted = await ports.auth.guests.count(
            await messageKeys(personId, request, options.clientAddress),
            day,
            limit,
          )
          if (!counted.ok || !counted.value || !isGuest(personId)) return counted
          // The guest is active today, so Wica keeps it for 30 more days (ADR 0029, 0040).
          const marked = await ports.auth.guests.markActive(guestIdOf(personId), now())
          return marked.ok ? counted : marked
        },
      }),
      ...requestServices({
        services: () => services,
        wake,
        programOf: async ({ caller, person }) =>
          conversationOfCaller(caller) === null && checkOfCaller(caller) === null
            ? programName(person, caller.slice(programCaller(person, '').length))
            : null,
        async checkOf({ caller, person }) {
          const named = checkOfCaller(caller)
          if (named === null) return null
          const [agent, kept] = await Promise.all([
            agents.agents.find(named.agentId),
            agents.agents.checks(person, named.agentId),
          ])
          if (!agent.ok || !kept.ok) return new Refusal('StorageUnavailable')
          const check = kept.value.find(({ id }) => id === named.checkId)
          return agent.value === null || check === undefined
            ? null
            : { conversation: named.agentId, agent: agent.value.title, note: check.note }
        },
        knownTo: known,
      }),
    )
  const services = createServices({
    services: all,
    calls: ports.calls,
    rights,
    callerOf,
    async placementOf(kind, id) {
      if (kind !== 'machine') {
        const found = await (kind === 'skill' ? ports.skills : ports.connectors).get(id)
        return found.ok ? ok(found.value?.placement ?? null) : found
      }
      const found = await ports.machines.machine(id)
      if (!found.ok || found.value === null) return found.ok ? ok(null) : found
      const { owner, visibility } = found.value
      return ok({ owner: { kind: 'person', personId: owner }, visibility })
    },
    now,
    newId,
    async rules({ principal, asked }, request, also = []) {
      const closed = machines?.computer
        ? await closedTerminal(machines.computer, request, async (id) => {
            const found = await ports.machines.machine(id)
            return found.ok ? (found.value?.name ?? null) : null
          })
        : null
      if (closed !== null) return ok({ answer: 'deny', reason: closed, decidedBy: 'wica' })
      const none = ok<readonly PermissionRule[]>([])
      const [instance, organization, personal] = await Promise.all([
        ports.rules.rules(ownerKey({ kind: 'instance' })),
        asked.organizationId === null
          ? none
          : ports.rules.rules(
              ownerKey({ kind: 'organization', organizationId: asked.organizationId }),
            ),
        agents ? agents.agents.permissionRules(principal.personId) : none,
      ])
      if (!instance.ok) return instance
      if (!organization.ok) return organization
      if (!personal.ok) return personal
      const levels = [instance.value, organization.value, [...also, ...personal.value], asked.rules]
      const trusts = levels.some((rules) => rules.some((rule) => rule.trust !== undefined))
      const trust = trusts ? await asked.trust() : 'untrusted'
      const nobody = { answer: 'pending', decidedBy: 'nobody' } as const
      const program = principal.kind === 'person' ? principal.program : undefined
      const asking = { ...request, trust, ...(program ? { program } : {}) }
      const answer = cascade(levels, asking, [], nobody)
      return ok(answer === nobody ? null : answer)
    },
  })
  return services
}
