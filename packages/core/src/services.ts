// The services of Wica (ADR 0056), composed once from each module's, with the permissions
// they answer to and the callers they know. Both the HTTP routes and the agents' tools reach this
// one composition, so nothing a person can do is written twice.

import { type Item, replay } from '@workers-intelligence-commons/harness'
import { createErasure, type Erasure } from './account/erasure.ts'
import { accountRequestServices } from './admin/account-requests.ts'
import { adminServices } from './admin/services.ts'
import { settingServices } from './settings/services.ts'
import { accountServices } from './account/services.ts'
import { grantable } from './agents/grantable.ts'
import { filesIn } from './agents/files.ts'
import { agentRefusal, reachAgentOf, readableBy, reachOf } from './agents/reach.ts'
import { AGENT_TOOLS, PAGE_MAX, toolsOfOthers } from './agents/tools.ts'
import { agentServices, makerWith } from './agents/services.ts'
import { knownTo, shownLog, sightOf } from './agents/shown.ts'
import { shownBytes } from './files/shown.ts'
import { stillHolds } from './auth/access.ts'
import { placeOf } from './auth/place.ts'
import { clientName } from './auth/port.ts'
import { hashToken } from './auth/tokens.ts'
import type { NoteStore } from './notes/port.ts'
import { authServices } from './auth/services.ts'
import { accessServices, type AccessServicesOptions, sharing } from './authz/access-services.ts'
import { type Deciding, deciding, goingAhead, type ThingOf } from './permissions/deciding.ts'
import { permissionServices } from './permissions/services.ts'
import { consentServices } from './consent/services.ts'
import { modelServices } from './models/services.ts'
import { bankPlacement } from './banks/port.ts'
import { bankServices } from './banks/services.ts'
import { spendingServices } from './spending/services.ts'
import { createQuotas } from './quotas/quotas.ts'
import { allOf, asAsked, askedForPage, writersIn } from './agents/asked.ts'
import {
  type Agents,
  type Check,
  type Conversation,
  conversationResource,
  currentJournal,
  journalsOf,
  nameOfRoom,
} from './agents/port.ts'
import {
  asAgent,
  countAnswers,
  giveBackAnswers,
  askersIn,
  begunIn,
  asPerson,
  endWhatNoLongerHolds,
  LINKED_KINDS,
  placed,
  type SharedKind,
  type Principal,
  readIn,
  rightsOf,
  sharedThatFar,
  union,
  UNKNOWN_ASKER,
} from './authz/port.ts'
import { chosenBy, keyOf } from './services/whose.ts'
import { roomWith } from './services/rooms.ts'
import { agentView, conversationView } from './agents/views.ts'
import { aroundServices } from './around/services.ts'
import { usernames } from './contacts/people.ts'
import { contactServices } from './contacts/services.ts'
import { linkServices } from './links/services.ts'
import { connectorResource } from './connectors/port.ts'
import { machineResource } from './machines/port.ts'
import { modelResource } from './models/access.ts'
import { skillResource, writtenByAnother } from './skills/port.ts'
import { connectorServices } from './connectors/services.ts'
import { PAGE_MESSAGE_MAX, pageServices } from './connectors/pages.ts'
import { connectorSignIn } from './connectors/sign-in.ts'
import { machineNames } from './machines/calls.ts'
import { closedTerminal, type ThisComputer } from './machines/this-computer.ts'
import { machineServices } from './machines/services.ts'
import { MACHINE_TOOLS, MACHINES_SERVER } from './machines/tools.ts'
import { INSTANCE_PROVIDER } from './models/port.ts'
import { fail, ok, type Result } from './result.ts'
import { skillServices } from './skills/services.ts'
import { GENERAL_NOTE, GENERAL_NOTE_LIMIT, noteServices } from './notes/services.ts'
import { folderResource } from './shelf/port.ts'
import { buttonServices } from './buttons/services.ts'
import type { OfferOptions } from './gifts/offer.ts'
import { type Copied, type GiftServicesOptions, giftServices } from './gifts/services.ts'
import { saidServices } from './said/services.ts'
import { sheetServices } from './sheet/services.ts'
import { changed } from './look/look.ts'
import { FIRST, lookView } from './look/port.ts'
import { lookServices } from './look/services.ts'
import { shelfServices } from './shelf/services.ts'
import {
  type Caller,
  callerNamed,
  callerText,
  type CallKey,
  type CallRecord,
  kindOfTool,
  type Phrase,
  type ProgramName,
  programNamed,
  programText,
  quoted,
  quotedAmong,
  Refusal,
  type Service,
  type Services,
  type ServiceCall,
} from './services/port.ts'
import { requestServices } from './services/requests.ts'
import { createServices } from './services/services.ts'
import { servicePermission, waitingCall } from './services/tools.ts'
import type { WicaOptions } from './options.ts'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'

const machineAt = async (machines: WicaOptions['ports']['machines'], id: string) => {
  const paired = await machines.machine(id)
  const found = paired.ok && paired.value === null ? await machines.endpoint(id) : paired
  return found.ok && found.value !== null
    ? ok({ machineId: id, owner: { kind: 'person', personId: found.value.owner } as const })
    : found.ok
      ? ok(null)
      : found
}

/** Whose what a permission names is, and the machine a Connector goes through (ADR 0084). */
const thingOf =
  ({ machines, connectors }: Pick<WicaOptions['ports'], 'machines' | 'connectors'>): ThingOf =>
  async ({ connectorId, machineId }) => {
    if (connectorId === undefined)
      return machineId === undefined ? ok(null) : machineAt(machines, machineId)
    const connector = await connectors.get(connectorId)
    if (!connector.ok || connector.value === null) return connector.ok ? ok(null) : connector
    const { owner } = connector.value.placement
    if (connector.value.machineId === null) return ok({ owner })
    const through = await machineAt(machines, connector.value.machineId)
    if (!through.ok) return through
    return ok({ owner, ...(through.value === null ? {} : { through: through.value }) })
  }

/** What decides which calls go ahead without asking (ADR 0084), over the ports of a Wica. */
export function decidingOf(
  ports: Pick<WicaOptions['ports'], 'permissions' | 'machines' | 'connectors' | 'orgs'>,
): Deciding {
  const { permissions, machines, orgs } = ports
  const names = machineNames({
    store: machines,
    async organizationsOf(personId) {
      const viewer = await orgs.viewer(personId)
      return viewer.ok
        ? ok([...viewer.value.organizations.keys()])
        : fail({ _tag: 'StorageUnavailable', cause: viewer.failure })
    },
  })
  return deciding({
    store: permissions,
    things: { ...permissions, thingOf: thingOf(ports) },
    async machineOf(person, machine) {
      const found = await names.find(person, machine)
      if (found.ok) return ok(found.value.id)
      return found.failure._tag === 'UnknownMachine'
        ? ok(null)
        : fail({ _tag: 'StorageUnavailable', cause: found.failure })
    },
  })
}

/** The script of a check as it calls a service: its agent, whose rights and answers are its own. */
export const callerOfCheck = (
  agent: Conversation,
  { id: checkId, trust, askedBy: asker }: Pick<Check, 'id' | 'trust' | 'askedBy'>,
  callId: string,
  /** Who wrote what the script read before this call. */
  readFrom: readonly string[] = [],
): Caller => ({
  ...callerOfAgent(
    {
      ...agent,
      askedBy: union(asker === null ? [] : [asker], readFrom),
      begunBy: asker === null ? [] : [asker],
    },
    callId,
    async () => trust,
  ),
  caller: callerText({ kind: 'check', agentId: agent.id, checkId }),
})

type JournalReader = { readonly read: (id: string) => Promise<Parameters<typeof replay>[0]> }

/** The agent as it made the call, for those who asked for the turn of that call (ADR 0082). */
export const asIn = async (
  journal: JournalReader,
  agent: Conversation,
  callId: string,
): Promise<Conversation> => asAsked(agent, await journal.read(currentJournal(agent)), callId)

/** A conversation's agent as it calls a service, with the trust of what woke it. */
export const callerOfAgent = (
  agent: Conversation,
  callId: string,
  trust: Caller['asked']['trust'],
): Caller => ({
  caller: callerText({ kind: 'agent', agentId: agent.id }),
  callId,
  principal: asAgent(agent),
  asked: {
    conversationId: agent.id,
    organizationId: agent.organizationId,
    trust,
  },
})

/** The trust of what triggered the turn under way, read from the conversation's journal. */
export const trustIn =
  (journal: JournalReader, agent: Conversation): Caller['asked']['trust'] =>
  async () =>
    replay(await journal.read(currentJournal(agent))).trust

/**
 * A program the person connected, as it calls a service: its own answers, those of the
 * person and those above apply to it.
 */
export const callerOfProgram = (principal: Principal, callId: string): Caller => {
  const program = principal.kind === 'person' ? principal.program : undefined
  const caller = callerText({
    kind: 'program',
    person: principal.personId,
    program: programNamed(program ?? ''),
  })
  return {
    caller,
    callId,
    principal,
    asked: {
      conversationId: caller,
      organizationId: null,
      trust: async () => 'known',
    },
  }
}

/** Erasing an account reaches each person's conversations, so only where they live here. */
export function erasureOf({
  ports,
  agents,
  machines,
  eraseConversations,
}: WicaOptions): Erasure | undefined {
  if (!agents) return undefined
  return createErasure({
    agents: eraseConversations ? { eraseOwner: eraseConversations } : agents.agents,
    people: ports.auth.people,
    orgs: ports.orgs,
    access: ports.access,
    links: ports.links,
    skills: ports.skills,
    connectors: ports.connectors,
    secrets: ports.secrets,
    machines: ports.machines,
    ...(machines ? { disconnect: (id: string) => machines.links.disconnect(id) } : {}),
    models: ports.models,
    quotas: createQuotas(ports.quotas, { dailyWakes: () => 0 }),
    consents: ports.consent,
    calls: ports.calls,
  })
}

/** What a Wicamarade can reach, by the names its person gave each thing (ADR 0085). */
export function reachOfRoom({ ports, agents }: WicaOptions): AccessServicesOptions['reachOf'] {
  return async (id) => {
    const found = agents ? await agents.agents.find(id) : ok(null)
    if (!found.ok) return found
    const agent = found.value
    if (agent?.agent !== 'agent') return ok(null)
    const ahead = await goingAhead(ports.permissions, agent.owner, [agent])
    if (!ahead.ok) return ahead
    const { connector, machine } = agent.grants
    const yolo = ahead.value.has(id)
    if (connector === null || machine === null) return ok({ tools: null, yolo })
    const named = await Promise.all([
      ...connector.map((it) => ports.connectors.get(it)),
      ...machine.map((it) => ports.machines.machine(it)),
    ])
    const tools: string[] = []
    for (const it of named) {
      if (!it.ok) return it
      if (it.value !== null) tools.push(it.value.name)
    }
    return ok({ tools, yolo })
  }
}

/** How the link of a copy is read, by its page as by the agents (ADR 0109). */
export function offersOf({ ports, now }: Pick<WicaOptions, 'ports' | 'now'>): OfferOptions {
  const { authorization } = ports
  const names = usernames({ store: ports.contacts, people: ports.auth.people, now })
  return {
    store: ports.gifts,
    async giver(personId) {
      const [found, named] = await Promise.all([
        ports.auth.people.get(personId),
        names.of([personId]),
      ])
      if (!found.ok || !named.ok) return null
      return { name: found.value?.name || 'Someone', username: named.value.get(personId) ?? null }
    },
    async usable(personId, skills) {
      const kept = []
      for (const id of skills) {
        const skill = await ports.skills.get(id)
        if (!skill.ok) return null
        // One of another person waits to be given to the copy itself (ADR 0082).
        if (skill.value === null || writtenByAnother(skill.value, personId)) continue
        const may = await authorization.may(
          asPerson(personId),
          'skill.use',
          skillResource(skill.value),
        )
        if (!may.ok) return null
        if (may.value) kept.push({ id, name: skill.value.name })
      }
      return kept
    },
    async makes(principal) {
      const may = await authorization.may(principal, 'agent.create', {
        kind: 'person',
        id: principal.personId,
      })
      return may.ok ? may.value : null
    },
  }
}

/** A name close to `name` that none of `taken` is: "Garden", then "Garden 2". */
function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((it) => it.trim().toLowerCase()))
  let free = name
  for (let n = 2; used.has(free.toLowerCase()); n++) free = `${name} ${n}`
  return free
}

/** Makes the Wicamarade that a link gives a copy of (ADR 0109). */
function copyMaker(deps: {
  readonly agents: Agents
  readonly notes: Pick<NoteStore, 'write'>
  readonly makerOf: ReturnType<typeof makerWith>
  readonly now: () => Date
}): GiftServicesOptions['make'] {
  const { agents, notes, makerOf, now } = deps
  const make = async (
    { principal, proposedBy, person: personId }: ServiceCall,
    { name, instructions, skills, look }: Copied,
    id?: string,
  ) => {
    const before = id === undefined ? ok(null) : await agents.find(id)
    if (!before.ok) return new Refusal('StorageUnavailable')
    if (before.value !== null && before.value.deletedAt !== null) return agentView(before.value)
    let agent = before.value
    if (agent === null) {
      // One that an agent or a program proposes is held as it is, and no freer than any other.
      const proposer = await makerOf(proposedBy ?? principal)
      if (proposer instanceof Refusal) return proposer
      const maker = proposer?.kind === 'agent' ? ({ ...proposer, copies: true } as const) : proposer
      const own = await agents.list(personId)
      if (!own.ok) return new Refusal('StorageUnavailable')
      const free = freeName(
        name,
        own.value.map(({ title }) => title),
      )
      const asked = { name: free, connectors: [], machines: [], skills }
      const made = await agents.create(personId, asked, maker, id)
      if (!made.ok) return agentRefusal(made.failure)
      agent = made.value
    }
    const root = { kind: 'agent', id: agent.id } as const
    // One without what it was made from is not what they accepted. One that was there already may
    // hold more since, so it stays, and the same request finishes it.
    const giveUp = async () => {
      if (before.value === null) {
        const trashed = await agents.trash(personId, root.id)
        if (trashed.ok) await agents.erase(personId, root.id)
      }
      return new Refusal('StorageUnavailable')
    }
    if (look !== null && agent.look === null) {
      const by = { kind: 'person', id: personId } as const
      const worn = changed(FIRST, look, by, now())
      const dressed = await agents.writeLook(personId, root.id, worn, FIRST.revision)
      if (!dressed.ok) return giveUp()
      agent = dressed.value
    }
    if (instructions === '') return agentView(agent)
    // The person read and accepted these words, so they stand where their own would.
    const note = { root, path: GENERAL_NOTE, text: instructions, links: [], askedBy: [] }
    const written = await notes.write(note, null, now())
    // One that was there already may have its text.
    const has = written.ok || (before.value !== null && written.failure._tag === 'Stale')
    return has ? agentView(agent) : giveUp()
  }
  /** The copies being made, by the identifier each will have. */
  const making = new Map<string, ReturnType<typeof make>>()
  return async (call, copied, action) => {
    if (action === undefined) return make(call, copied)
    const id = `agent-${(await hashToken(`${call.person}\n${action}\ncopy`)).slice(0, 32)}`
    // Sent again while the first is still at it, it waits for what that one makes.
    const one = making.get(id) ?? make(call, copied, id).finally(() => making.delete(id))
    making.set(id, one)
    return one
  }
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

/** The same, for what fails when the log does not answer. */
const journalIn = (agents: NonNullable<WicaOptions['agents']>): JournalReader => ({
  async read(journal) {
    const items = await itemsIn(agents)(journal)
    if (items === null) throw new Error('the conversation could not be read')
    return items
  },
})

/** The services of the pages of Connectors (ADR 0059), over the conversations' journals. */
function pagesOf(options: WicaOptions, agents: NonNullable<WicaOptions['agents']>) {
  const rights = rightsOf(options.ports.authorization, options.ports.orgs)
  return pageServices({
    ...(options.connectors?.pages ?? NO_PAGES),
    conversationOf: (call, id, action) =>
      reachOf(agents.agents, rights)(call.principal, id, action),
    itemsOf: itemsIn(agents),
    own: options.interfaceAddress === undefined ? [] : [options.interfaceAddress],
    async message(conversation, callId, text, key, by) {
      const sent = await agents.agents.pageMessage(conversation.id, callId, text, key, { by })
      return sent.ok
    },
    now: options.now,
  })
}

/** Finds a thing that can be shared, where its module keeps it. */
export function sharedThings({
  ports,
  agents,
  sharedElsewhere,
}: WicaOptions): AccessServicesOptions['thingOf'] {
  const elsewhere: AccessServicesOptions['thingOf'] = async (kind, id) =>
    (await sharedElsewhere?.(kind, id)) ?? ok(null)
  const room = async (id: string) => (agents ? agents.agents.find(id) : ok(null))
  /** The Wicamarades of a channel; one that is gone is left out. */
  const membersOf = async (ids: readonly string[]) => {
    const met = await Promise.all(
      ids.map(async (id) => {
        // Where people's agents live apart, those of others are in another place.
        const agent = await agents?.agents.look(id)
        if (!agent?.ok || agent.value === null) return []
        const { title: name, owner, look } = agent.value
        const wears = lookView(look)?.wears
        return [{ id, name, owner, ...(wears === undefined ? {} : { wears }) }]
      }),
    )
    return met.flat()
  }
  return async (kind, id) => {
    switch (kind) {
      case 'agent':
      case 'channel': {
        const found = await room(id)
        if (!found.ok) return found
        if (found.value === null) return elsewhere(kind, id)
        const resource = conversationResource(found.value)
        if (resource.sharedAs?.kind !== kind) return ok(null)
        const view = conversationView(found.value)
        const working = kind === 'channel' ? await agents?.agents.workingIn(found.value) : undefined
        return ok({
          name: found.value.title,
          resource,
          view,
          ...(kind === 'channel' ? { members: await membersOf(view.members ?? []) } : {}),
          ...(working?.ok && working.value.length > 0 ? { working: working.value } : {}),
        })
      }
      case 'machine': {
        const found = await ports.machines.machine(id)
        if (!found.ok) return found
        return ok(found.value && { name: found.value.name, resource: machineResource(found.value) })
      }
      case 'connector': {
        const found = await ports.connectors.get(id)
        if (!found.ok) return found
        return ok(
          found.value && { name: found.value.name, resource: connectorResource(found.value) },
        )
      }
      case 'skill': {
        const found = await ports.skills.get(id)
        if (!found.ok) return found
        return ok(found.value && { name: found.value.name, resource: skillResource(found.value) })
      }
      case 'model': {
        const found = await ports.models.connections([id])
        if (!found.ok) return found
        const [connection] = found.value
        if (connection === undefined) return ok(null)
        const { owner, provider, serverId } = connection
        const server = serverId === null ? ok(null) : await ports.models.server(serverId)
        if (!server.ok) return server
        return ok({
          name: server.value?.name ?? provider,
          resource: modelResource(owner, provider),
        })
      }
      case 'bank': {
        const found = await ports.banks.get(id)
        if (!found.ok) return found
        return ok(
          found.value && {
            name: found.value.name,
            resource: placed('bank', id, bankPlacement(found.value)),
          },
        )
      }
      case 'folder': {
        const found = await agents?.shelf.thing(id)
        if (!found) return ok(null)
        if (!found.ok) return found.failure._tag === 'UnknownThing' ? elsewhere(kind, id) : found
        const { kind: is, name, room: roomId, takenAt } = found.value
        if (is !== 'folder' || takenAt !== null) return ok(null)
        const of = await room(roomId)
        if (!of.ok || of.value === null) return of as Result<null, { _tag: string }>
        return ok({ name, room: roomId, resource: folderResource(id, of.value.owner) })
      }
    }
  }
}

/** The tools a conversation has besides the services, by what they do. */
const besideServices = [...AGENT_TOOLS, ...MACHINE_TOOLS].flatMap(({ name, annotations, meta }) => {
  const kind = kindOfTool({ tool: name, annotations: annotations ?? {}, meta: meta ?? {} })
  return kind === null ? [] : [{ name, kind }]
})

const keySaid =
  (name: string): Phrase =>
  (say) =>
    say('agreements', 'key', { name })

export function wicaServices(options: WicaOptions): Services {
  const { ports, auth, agents, machines, now, secrets, connectors } = options
  const { authorization, orgs } = ports
  const rights = rightsOf(authorization, orgs)
  const newId = agents?.newId ?? (() => crypto.randomUUID())
  // Setting a cap and forgetting a node need neither the period nor the wake-ups' default.
  const quotas = createQuotas(ports.quotas, { dailyWakes: () => 0 })
  const signIn = auth.mode.kind === 'sign-in' ? auth.mode.signIn : null
  const erasure = erasureOf(options)
  const known = knownOf(options)

  /** Wakes the agent whose call the person answered; a program asks again by itself. */
  const wake = async (person: string, { caller, callId }: CallKey) => {
    const named = callerNamed(caller)
    if (named?.kind === 'check')
      await agents?.agents.checkAnswered(person, named.agentId, named.checkId)
    if (named?.kind === 'agent') await agents?.agents.answerTool(person, named.agentId, callId, {})
  }

  /** A program of the person, its name alone and in words; `null` when Wica no longer knows it. */
  const programOf = async (person: string, program: ProgramName) => {
    if (program.kind === 'unknown') return null
    if (program.kind === 'key') {
      const keys = await ports.auth.apiKeys.list(person)
      if (!keys.ok) return new Refusal('StorageUnavailable')
      const key = keys.value.find(({ id }) => id === program.id)
      return key === undefined
        ? null
        : { name: key.name, said: keySaid(quotedAmong(key, keys.value)) }
    }
    const client = await ports.auth.oauth.client(program.id)
    if (!client.ok) return new Refusal('StorageUnavailable')
    if (client.value === null) return null
    // A program names itself, so where its sign-in goes back to tells two of one name apart.
    const name = clientName(client.value)
    const [back] = client.value.redirectUris
    const host = back !== undefined && URL.canParse(back) ? new URL(back).host : ''
    const said: Phrase = (say) =>
      host === ''
        ? say('agreements', 'program', { name: quoted(name) })
        : say('agreements', 'programAt', { name: quoted(name), host })
    return { name, said }
  }
  const programName = async (person: string, program: ProgramName) => {
    const found = await programOf(person, program)
    return found === null || found instanceof Refusal ? found : found.name
  }

  /** The caller of a kept call with its rights of now; `null` when it is gone. */
  const callerOf = async (record: CallRecord): Promise<Caller | null> => {
    const { caller, callId, person } = record
    const named = callerNamed(caller)
    if (named === null) return null
    if (named.kind === 'agent') {
      const found = await agents?.agents.find(named.agentId)
      if (!agents || !found?.ok || found.value?.owner !== person) return null
      const asked = await asIn(journalIn(agents), found.value, callId)
      const { askedBy } = record
      const agent =
        askedBy === null
          ? asked
          : {
              ...found.value,
              askedBy,
              begunBy: askedBy.filter((id) => !readIn(asAgent(asked)).includes(id)),
            }
      return callerOfAgent(agent, callId, async () => 'known')
    }
    if (named.kind === 'check') {
      const found = await agents?.agents.find(named.agentId)
      const kept = await agents?.agents.checks(person, named.agentId)
      const own = kept?.ok ? kept.value.find(({ id }) => id === named.checkId) : undefined
      return found?.ok && found.value?.owner === person && own
        ? callerOfCheck(found.value, own, callId, record.askedBy ?? [])
        : null
    }
    const { program } = named
    const credential = program.kind === 'key' ? 'api-key' : 'oauth'
    if (program.kind === 'key') {
      const keys = await ports.auth.apiKeys.list(person)
      const key = keys.ok ? keys.value.find(({ id }) => id === program.id) : undefined
      if (!key || (key.expiresAt !== null && key.expiresAt <= now())) return null
    }
    return callerOfProgram(
      {
        kind: 'person',
        personId: person,
        credential,
        program: programText(program),
        rights: record.rights ?? [],
      },
      callId,
    )
  }

  /** Makes a change of who a thing is shared with hold at once. */
  const accessChanged: AccessServicesOptions['changed'] = async (kind, id) => {
    if (kind === 'agent' || kind === 'channel') await agents?.accessChanged(id)
  }
  const names = usernames({ store: ports.contacts, people: ports.auth.people, now })
  const people = contactServices({
    store: ports.contacts,
    names,
    people: ports.auth.people,
    rights,
    tries: ports.auth.tries,
    // Whoever asked shares it now, as they may do now.
    async open(from, personId, { roomId, level, paidBy }) {
      // The bank that was to pay is gone: nobody chose that the person's own key pays instead.
      if (paidBy?.bankId === null) return
      const give = sharingServices.find(({ name }) => name === 'give_access')
      const call = { principal: asPerson(from), person: from }
      for (const kind of LINKED_KINDS) {
        const found = await sharingOptions.thingOf(kind, roomId)
        if (!found.ok || found.value === null) continue
        const input = {
          thing: { kind, id: roomId },
          with: { kind: 'person', id: personId },
          level,
          ...(paidBy === undefined ? {} : { bank: paidBy.bankId }),
        }
        await give?.run(call, input)
      }
    },
    async part(one, other) {
      const lost: { readonly kind: SharedKind; readonly id: string }[] = []
      for (const [by, to] of [
        [one, other],
        [other, one],
      ] as const) {
        const taken = await ports.access.takeAll(by, to)
        if (!taken.ok) return taken
        lost.push(...taken.value)
      }
      // Neither keeps anything of what is the other's, by whomever it came, and nor does anyone they
      // shared it with. What is shared with many changes for the two as well: their Wicamarades leave
      // each other's channels.
      for (const [owner, person] of [
        [one, other],
        [other, one],
      ] as const) {
        const closed = await ports.links.part(owner, person)
        if (!closed.ok) return closed
        const taken = await ports.access.part(owner, person)
        if (!taken.ok) return taken
        lost.push(...closed.value, ...taken.value)
      }
      const all = new Map(lost.map((it) => [`${it.kind}/${it.id}`, it]))
      for (const { kind, id } of all.values()) {
        const ended = await endWhatNoLongerHolds({ ...ports, orgs }, kind, id)
        if (!ended.ok) return ended
        await accessChanged(kind, id)
      }
      return ok(undefined)
    },
    now,
  })
  const sharingOptions: AccessServicesOptions = {
    rights,
    access: ports.access,
    orgs,
    people: ports.auth.people,
    links: ports.links,
    banks: ports.banks,
    knows: people.knows,
    reachOf: reachOfRoom(options),
    thingOf: sharedThings(options),
    changed: accessChanged,
    stillHolds: stillHolds(ports.auth, now),
    now,
  }
  const sharingServices = accessServices(sharingOptions)
  const personName = async (personId: string) => {
    const found = await ports.auth.people.get(personId)
    return (found.ok && found.value?.name) || null
  }
  /** Those who asked an agent for something, as whoever answers for it reads them. */
  const askerNames = (askers: readonly string[]) =>
    Promise.all(
      askers.map(
        async (id) => (id === UNKNOWN_ASKER ? null : await personName(id)) ?? 'someone else',
      ),
    )

  const all: Service[] = [
    ...adminServices({
      authorization,
      orgs,
      quotas,
      spending: ports.spending,
      now,
      people: ports.auth.people,
      signUp: ports.auth.signUp,
      signIn,
      ...(erasure ? { erasure } : {}),
    }),
    ...accountRequestServices({
      authorization,
      orgs,
      signUp: ports.auth.signUp,
      tries: ports.auth.tries,
      access: ports.access,
      signIn,
      ...(options.scim ? { scim: options.scim } : {}),
      placeOf: (request) => placeOf(options.clientAddress?.(request)),
      now,
    }),
    ...(options.administration
      ? settingServices({
          authorization,
          orgs,
          administration: options.administration,
          signIn,
          now,
          newId,
        })
      : []),
    ...authServices({
      stores: ports.auth,
      signIn,
      rights,
      now,
      permissions: ports.permissions,
      ...(agents ? { notified: agents.agents } : {}),
    }),
    ...sharingServices,
    ...linkServices({ ...sharingOptions, ...sharing(sharingOptions), links: ports.links, newId }),
    ...people.services,
    ...permissionServices({
      rights,
      store: ports.permissions,
      thingOf: thingOf(ports),
      orgs,
      async programSaid(person, program) {
        const found = await programOf(person, program)
        return found === null || found instanceof Refusal ? found : found.said
      },
      async placesOf({ personId, organizationIds }) {
        // The people of a database are never named by the empty text, so it stands for nobody.
        const nobody = ''
        const [services, computers, addresses] = await Promise.all([
          ports.connectors.visibleTo({ personId: personId ?? nobody, organizationIds }),
          ports.machines.machinesFor(personId ?? nobody, organizationIds),
          ports.machines.endpoints(personId ?? nobody),
        ])
        if (!services.ok) return services
        if (!computers.ok) return computers
        if (!addresses.ok) return addresses
        return ok({
          connectors: services.value.map(({ id, name, placement: { owner } }) => ({
            id,
            name,
            whose: {
              owner: owner.kind === 'person' ? owner.personId : null,
              things: [{ kind: 'connector', id, level: 'manage' }],
            },
          })),
          machines: [
            ...computers.value.map(({ id, name, owner }) => ({
              id,
              name,
              whose: {
                owner,
                things: [{ kind: 'machine' as const, id, level: 'manage' as const }],
              },
            })),
            // Nobody else reaches an address.
            ...addresses.value.map(({ id, name, owner }) => ({ id, name, whose: { owner } })),
          ],
        })
      },
      actions: () => [...all, ...besideServices],
      now,
      ...(agents
        ? {
            agentOf: (call, id) =>
              reachAgentOf(reachOf(agents.agents, rights))(call.principal, id, 'agent.manage'),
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
        people: ports.auth.people,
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
      ...skillServices({
        authorization,
        store: ports.skills,
        grants: ports.grants,
        orgs,
        now,
        newId,
      }),
      ...noteServices({
        authorization,
        store: ports.notes,
        orgs,
        now,
        scripts: agents.scripts,
        async conversation(id) {
          const found = await agents.agents.find(id)
          return found.ok ? found.value : null
        },
        async agentsOf(personId) {
          const found = await agents.agents.list(personId)
          return found.ok ? found.value.filter((a) => a.agent !== null && a.deletedAt === null) : []
        },
        nameOf: personName,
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
        signIn,
        authorization,
        people: ports.auth.people,
        orgs,
        agents: agents.agents,
        names,
        // The export leaves Wica too, so it reads what every other reader reads (ADR 0060).
        log: shownOf(options, agents),
        files: agents.files,
        shelf: agents.shelf,
        async shown(personId) {
          const values = await known(personId)
          return values.ok
            ? ok({
                value: (it) => values.value.value(it),
                bytes: (file, bytes) => shownBytes(file, bytes, values.value).body,
              })
            : values
        },
        permissions: ports.permissions,
        skills: ports.skills,
        apiKeys: ports.auth.apiKeys,
        connectors: ports.connectors,
        buttons: ports.buttons,
        notes: ports.notes,
        gifts: ports.gifts,
        machines: ports.machines,
        models: ports.models,
        banks: ports.banks,
        conversationStream,
        now,
        ...(erasure ? { erasure } : {}),
        ...(secrets ? { secrets } : {}),
        ...(options.consents ? { consents: options.consents } : {}),
      }),
      ...aroundServices({
        access: ports.access,
        links: ports.links,
        contacts: ports.contacts,
        orgs,
        people: ports.auth.people,
        knows: people.knows,
        async roomsOf(personId) {
          const found = await agents.agents.rooms(personId)
          return found.ok ? ok(found.value.map(conversationView)) : found
        },
        thingOf: sharingOptions.thingOf,
        now,
      }),
      ...buttonServices({
        store: ports.buttons,
        async roomOf(call, id) {
          const { principal } = call
          const found = await reachOf(agents.agents, rights)(principal, id, 'conversation.talk')
          if (found instanceof Refusal) return found
          // A seat is an agent's place in a channel: the person writes in the channel.
          if (found.agent === 'seat') return new Refusal('UnknownConversation')
          return principal.kind === 'agent' && !readableBy(principal.agentId, found)
            ? new Refusal('Forbidden', 'An agent makes a button for its own room.')
            : found
        },
        now,
        newId,
      }),
      ...giftServices({
        ...offersOf(options),
        store: ports.gifts,
        async giveable({ principal, person }, id) {
          const reach = reachAgentOf(reachOf(agents.agents, rights))
          const found = await reach(principal, id, 'conversation.see')
          if (found instanceof Refusal) return found
          if (found.agent !== 'agent') return new Refusal('NotAnAgent')
          if (found.deletedAt !== null) return new Refusal('UnknownConversation')
          if (found.owner !== person)
            return new Refusal('Forbidden', 'Only its owner gives a copy of a Wicamarade.')
          const refused = await rights.deny(principal, 'access.manage', conversationResource(found))
          return refused ?? found
        },
        async servicesOf({ grants }) {
          const named: string[] = []
          for (const id of grants.connector ?? []) {
            const found = await ports.connectors.get(id)
            if (!found.ok) return new Refusal('StorageUnavailable')
            if (found.value !== null) named.push(found.value.name)
          }
          return [...new Set(named)]
        },
        async placeOf({ proposedBy }) {
          if (proposedBy?.kind !== 'agent') return null
          const maker = await agents.agents.find(proposedBy.agentId)
          if (!maker.ok) return new Refusal('StorageUnavailable')
          const id = maker.value?.organizationId ?? null
          if (id === null) return null
          const found = await ports.orgs.organization(id)
          return found.ok ? (found.value?.name ?? id) : new Refusal('StorageUnavailable')
        },
        make: copyMaker({
          agents: agents.agents,
          notes: ports.notes,
          makerOf: makerWith(rights.denyOwn),
          now,
        }),
        instructionsMost: GENERAL_NOTE_LIMIT,
        now,
        newId,
      }),
      ...pagesOf(options, agents),
      ...saidServices({
        search: agents.said,
        rights,
        async conversationOf({ principal }, id) {
          const found = await reachOf(agents.agents, rights)(principal, id, 'conversation.see')
          if (found instanceof Refusal || principal.kind !== 'agent') return found
          return readableBy(principal.agentId, found)
            ? found
            : new Refusal('Forbidden', 'An agent reads only the conversations it belongs to.')
        },
        async conversationsOf({ person, principal }) {
          const [rooms, questions] = await Promise.all([
            agents.agents.rooms(person),
            agents.agents.withoutAgent(person),
          ])
          if (!rooms.ok || !questions.ok) return new Refusal('StorageUnavailable')
          const both = [...rooms.value, ...questions.value]
          return principal.kind === 'agent'
            ? both.filter((it) => readableBy(principal.agentId, it))
            : both
        },
        async writersOf(journal, owner) {
          const items = await itemsIn(agents)(journal)
          return items && writersIn(items, owner)
        },
      }),
      ...shelfServices({
        authorization,
        shelf: agents.shelf,
        files: agents.files,
        conversationOf: (call, id, action) =>
          reachOf(agents.agents, rights)(call.principal, id, action),
        async sharedFolder(call, folder, action) {
          const found = await agents.agents.find(folder.room)
          if (!found.ok) return new Refusal('StorageUnavailable')
          if (found.value === null) return new Refusal('UnknownConversation')
          const resource = folderResource(folder.id, found.value.owner)
          const seen = await rights.may(call.principal, 'folder.see', resource)
          if (seen === null) return new Refusal('StorageUnavailable')
          if (!seen) return new Refusal('UnknownConversation')
          return (await rights.deny(call.principal, action, resource)) ?? found.value
        },
        itemsOf: itemsIn(agents),
        async message(conversationId, { callId, name }, text, key, by, from) {
          const about = { kept: name, by, ...(from === undefined ? {} : { from }) }
          const sent = await agents.agents.pageMessage(conversationId, callId, text, key, about)
          return sent.ok
        },
        nameOf: personName,
        askedForPage(items, owner, callId) {
          const shown = askedForPage(items, owner, callId)
          return shown && allOf(shown)
        },
        writersIn,
        readableBy,
        filesIn,
        pageMax: PAGE_MAX,
        messageMax: PAGE_MESSAGE_MAX,
      }),
      ...sheetServices({
        room: roomWith({
          authorization,
          conversationOf: (call, id, action) =>
            reachOf(agents.agents, rights)(call.principal, id, action),
          readableBy,
        }),
        write: ({ owner, id }, sheet, revision) =>
          agents.agents.writeSheet(owner, id, sheet, revision),
        refusal: agentRefusal,
        nameOf: personName,
        async thingsOf(room) {
          const found = await agents.shelf.of([room])
          return found.ok ? new Set(found.value.map(({ id }) => id)) : null
        },
        now,
        newId,
      }),
      ...lookServices({
        agentOf: ({ principal }, id, action) =>
          reachAgentOf(reachOf(agents.agents, rights))(principal, id, action),
        write: ({ owner, id }, look, revision) =>
          agents.agents.writeLook(owner, id, look, revision),
        refusal: agentRefusal,
        nameOf: personName,
        files: agents.files,
        async reads({ principal }, id) {
          // Where people's agents live apart, the room of someone else is in another place.
          const everywhere = { find: agents.agents.look }
          const found = await reachOf(everywhere, rights)(principal, id, 'conversation.see')
          if (found instanceof Refusal) return found.error === 'StorageUnavailable' ? found : false
          return principal.kind !== 'agent' || readableBy(principal.agentId, found)
        },
        async named(agent, file) {
          const onShelf = await agents.shelf.filesOf(agent.id)
          if (!onShelf.ok) return null
          if (onShelf.value.has(file)) return true
          for (const journal of journalsOf(agent)) {
            const items = await itemsIn(agents)(journal)
            if (items === null) return null
            if (filesIn(items).includes(file)) return true
          }
          return false
        },
        now,
      }),
      ...consentServices({
        ...(options.consents ? { consents: options.consents } : {}),
        now,
      }),
      ...spendingServices({
        authorization,
        orgs,
        people: ports.auth.people,
        store: ports.spending,
        quotas,
        access: agents.models.access,
        async roomsOf(personId) {
          const found = await agents.agents.list(personId)
          return found.ok ? ok(found.value.filter(({ agent }) => agent === 'agent')) : found
        },
        async lentTo(personId) {
          const lent = await agents.paying.lentTo(personId)
          if (!lent.ok) return lent
          const left = []
          for (const { id, personId: owner } of lent.value) {
            if (owner === personId) continue
            const found = await ports.banks.left(id, personId, now())
            if (!found.ok) return found
            if (found.value !== null) left.push(found.value)
          }
          return ok(left)
        },
        setPrices: agents.models.setPrices,
        creditOf: agents.models.creditOf,
        alone: agents.alone,
        now,
      }),
      ...bankServices({
        store: ports.banks,
        access: ports.access,
        rights,
        paying: agents.paying,
        knows: people.knows,
        keysOf: (personId) => agents.models.access({ kind: 'person', personId }),
        managed: (call, id) =>
          reachOf(agents.agents, rights)(call.principal, id, 'conversation.manage'),
        goOn: (roomId) => agents.agents.creditCame(roomId),
        tell: agents.tell,
        now,
        newId,
      }),
      ...modelServices({
        authorization,
        access: agents.models,
        orgs,
        managed: (call, id) =>
          reachOf(agents.agents, rights)(call.principal, id, 'conversation.manage'),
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
        stillHolds: stillHolds(ports.auth, now),
        models: agents.models,
        alone: agents.alone,
        async paidBy(agent) {
          const { askedBy: _asked, ...itself } = agent
          const bank = await agents.paying.bankOf(itself)
          // A bank that is gone pays for nothing, and no limit is needed for that.
          if (!bank.ok) return bank.failure._tag === 'BankGone' ? 'owner' : null
          if (bank.value !== null)
            return bank.value.bank.personId === agent.owner ? 'owner' : 'someone'
          const [chosen, reached] = await Promise.all([
            agents.models.chosen(itself),
            agents.models.models({
              principal: asPerson(agent.owner),
              agent: itself,
            }),
          ])
          if (!chosen.ok || !reached.ok) return null
          const model = reached.value.models.find(({ id }) => id === chosen.value.model)
          return model?.access === 'instance' || model?.provider.id === INSTANCE_PROVIDER
            ? 'instance'
            : model?.access === 'shared'
              ? 'someone'
              : 'owner'
        },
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
          whoIs: offersOf(options).giver,
        }),
        warned: (personId) => ports.permissions.warned(personId),
        accepted: (agentId) => ports.grants.accepted(agentId),
        newTexts: (agentIds) => ports.grants.newer(agentIds),
        yolo: (personId, found) => goingAhead(ports.permissions, personId, found),
        async nameOf(personId) {
          const found = await ports.auth.people.get(personId)
          if (!found.ok) return new Refusal('StorageUnavailable')
          return found.value?.name || 'Someone'
        },
        askerNames,
        programName: (person, program) => programName(person, programNamed(program)),
        async decided(principal, conversationId, callId, decision, origin) {
          const key = { caller: callerText({ kind: 'agent', agentId: conversationId }), callId }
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
              const agent = await asIn(journalIn(agents), found.value, callId)
              const caller = callerOfAgent(agent, callId, async () => waiting.trust)
              await servicePermission(services, caller, waiting)
              kept = await ports.calls.get(key)
            }
          }
          if (!kept.ok) return new Refusal('StorageUnavailable')
          return kept.value === null ? null : services.decide(principal, key, decision, origin)
        },
        answerableInWords: (conversationId, callId, changes) =>
          services.answerableInWords(
            { caller: callerText({ kind: 'agent', agentId: conversationId }), callId },
            changes,
          ),
      }),
      ...requestServices({
        services: () => services,
        wake,
        async programOf({ caller, person }) {
          const named = callerNamed(caller)
          return named?.kind === 'program' ? programName(person, named.program) : null
        },
        async checkOf({ caller, person }) {
          const named = callerNamed(caller)
          if (named?.kind !== 'check') return null
          const [agent, kept] = await Promise.all([
            agents.agents.find(named.agentId),
            agents.agents.checks(person, named.agentId),
          ])
          if (!agent.ok || !kept.ok) return new Refusal('StorageUnavailable')
          const check = kept.value.find(({ id }) => id === named.checkId)
          return agent.value === null || check === undefined
            ? null
            : chosenBy(
                { conversation: named.agentId, agent: agent.value.title, note: check.note },
                { ...nameOfRoom(agent.value), fields: ['agent'] },
              )
        },
        async askersOf(call) {
          const caller = await callerOf(call)
          return caller === null
            ? { all: [], begun: [] }
            : { all: askersIn(caller.principal), begun: begunIn(caller.principal) }
        },
        askerNames,
        nameOf: personName,
        knownTo: known,
      }),
    )
  const services = createServices({
    services: all,
    countAnswer: countAnswers({ authorization, guests: ports.auth.guests, now }),
    giveBackAnswer: giveBackAnswers(ports.auth.guests, now),
    calls: ports.calls,
    rights,
    nameOf: personName,
    callerOf,
    async approves(principal, { caller }) {
      const named = callerNamed(caller)
      if (named?.kind !== 'agent') return false
      const found = await agents?.agents.find(named.agentId)
      if (!found?.ok || found.value === null) return false
      const may = await authorization.may(
        principal,
        'conversation.approve',
        conversationResource(found.value),
      )
      return may.ok && may.value
    },
    async manage(agentId, askers) {
      const found = await agents?.agents.find(agentId)
      if (!found?.ok || found.value === null) return false
      const resource = conversationResource(found.value)
      for (const person of askers) {
        const may =
          person !== UNKNOWN_ASKER &&
          (await rights.may(asPerson(person), 'conversation.manage', resource))
        if (may !== true) return false
      }
      return true
    },
    ...(agents ? { ofTools: toolsOfOthers(agents.agents) } : {}),
    async reached(things, owner) {
      const open = new Set((await sharedThatFar(ports.access, things)).map(keyOf))
      // The Wicamarades of others write in a channel too, without its being shared with their people.
      for (const thing of things) {
        if (thing.kind !== 'channel' || thing.level === 'manage' || open.has(keyOf(thing))) continue
        const channel = await agents?.agents.find(thing.id)
        const place = channel?.ok ? channel.value?.place : null
        const members =
          place?.kind === 'channel'
            ? await Promise.all(place.members.map((id) => agents?.agents.look(id)))
            : [undefined]
        if (members.some((it) => !it?.ok || (it.value !== null && it.value.owner !== owner)))
          open.add(keyOf(thing))
      }
      return open
    },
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
    permissions: decidingOf(ports),
    ...(machines?.computer
      ? {
          closed: (call) =>
            closedTerminal(machines.computer as ThisComputer, call, async (id) => {
              const found = await ports.machines.machine(id)
              return found.ok ? (found.value?.name ?? null) : null
            }),
        }
      : {}),
  })
  return services
}
