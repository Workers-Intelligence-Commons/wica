// The person's account as services (ADR 0008, 0027, 0056): who they are, their theme, the end of
// their setup, their answers to the association's texts, everything the account holds as one file,
// and deleting it.

import {
  type AccountView,
  apiPaths,
  type ConsentAnswerView,
  type ConversationEntry,
  type FileSpaceView,
  type RoleName,
  isLanguage,
  LANGUAGE_CHOICES,
  LANGUAGES,
} from '@workers-intelligence-commons/wica-client/api'
import { journalId } from '@workers-intelligence-commons/wica-client/protocol'
import type { ChannelTarget, Conversation } from '../agents/port.ts'
import { isInterface, type Principal, TEXT_SIZES, THEMES } from '../auth/port.ts'
import { rightsOf } from '../authz/port.ts'
import {
  chosenBy,
  NOTHING,
  object,
  oneOf,
  Refusal,
  type Service,
  type ServiceCall,
} from '../services/port.ts'
import { FRESH_SIGN_IN_MINUTES } from './erasure.ts'
import type { Bytes } from '../files/port.ts'
import type { NoteRoot } from '../notes/port.ts'
import type { AccountOptions } from './port.ts'
import { type ZipEntry, zipped } from './zip.ts'

/** What the export gives back: a ZIP file, written as it is read, and the name it is kept under. */
export type ExportedFile = { readonly name: string; readonly body: Bytes }

const unavailable = () => new Refusal('StorageUnavailable')

const conversationOf = (
  agent: Conversation,
  items: readonly unknown[],
  earlier: readonly (readonly unknown[])[],
) => ({
  id: agent.id,
  agent: agent.agent,
  madeBy: agent.madeBy,
  place: agent.place,
  title: agent.title,
  instructions: agent.instructions,
  grants: agent.grants,
  model: agent.model,
  organizationId: agent.organizationId,
  toolMode: agent.toolMode,
  stopped: agent.stopped,
  createdAt: agent.createdAt.toISOString(),
  deletedAt: agent.deletedAt?.toISOString() ?? null,
  sheet: agent.sheet,
  look: agent.look,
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
    const { keys: _keys, takenBack: _takenBack, ...rest } = target
    return rest
  }
  if (target.channel !== 'email' || target.confirmation === undefined) return target
  const { confirmation, ...rest } = target
  return { ...rest, confirmed: confirmation.state === 'confirmed' }
}

export function accountServices(options: AccountOptions): readonly Service[] {
  const { authorization, people, orgs, agents, now } = options
  const { may, denyOwn } = rightsOf(authorization, orgs)
  /** Why someone without an account yet may not do this; `null` for anyone else. */
  const refusedToGuests = async (person: string) => {
    const guest = await authorization.isGuest(person)
    if (!guest.ok) return unavailable()
    return guest.value ? new Refusal('Forbidden') : null
  }
  const seesAll = async ({ principal }: ServiceCall) =>
    (await denyOwn(principal, 'settings.manage')) ?? denyOwn(principal, 'conversation.see')

  /** The account as the person sees it. */
  const account = async ({ principal, person }: ServiceCall): Promise<AccountView | null> => {
    const [found, viewer, administrator, admins, named] = await Promise.all([
      people.get(person),
      orgs.viewer(person),
      may(principal, 'instance.administer', { kind: 'instance' }),
      orgs.instanceAdmins(),
      options.names.of([person]),
    ])
    if (!found.ok || !viewer.ok || administrator === null || !admins.ok || !named.ok) return null
    const awaited = options.signIn?.awaited ? await options.signIn.awaited() : null
    if (awaited?.ok === false) return null
    const turned =
      administrator && options.signIn?.turnedAway ? await options.signIn.turnedAway() : null
    if (turned?.ok === false) return null
    const late = awaited?.value.people.some((it) => it.id === person) === true
    const { until = null, byAddress = false } = awaited?.value ?? {}
    const organizations: { id: string; name: string; role: RoleName }[] = []
    for (const [id, role] of viewer.value.organizations) {
      const organization = await orgs.organization(id)
      if (!organization.ok) return null
      organizations.push(
        chosenBy({ id, name: organization.value?.name ?? id, role }, { owner: null }),
      )
    }
    return {
      id: person,
      name: found.value?.name ?? '',
      username: named.value.get(person) ?? null,
      administrator,
      awaitsAdministrator: !administrator && admins.value.length === 0,
      email: found.value?.email ?? null,
      // Nothing is asked of anyone before an administrator showed that people can come in.
      move:
        late && (until !== null || administrator)
          ? {
              until: until?.toISOString() ?? null,
              byAddress: byAddress && found.value?.email != null,
            }
          : null,
      turnedAwaySince: turned?.value?.toISOString() ?? null,
      signedInAt:
        principal.kind === 'person' ? (principal.signedInAt?.toISOString() ?? null) : null,
      setupEndedAt: found.value?.setupEndedAt?.toISOString() ?? null,
      theme: found.value?.theme ?? null,
      language: found.value?.language ?? 'system',
      systemLanguage: found.value?.systemLanguage ?? null,
      textSize: found.value?.textSize ?? null,
      organizations: organizations.toSorted((a, b) => a.name.localeCompare(b.name)),
    }
  }

  const answers = async (personId: string) =>
    options.consents ? options.consents.answers(personId) : ({ ok: true, value: [] } as const)
  /** What is on the shelves of `rooms`, those taken off included; `null` when it could not be read. */
  const shelvesOf = async (rooms: readonly string[]) => {
    const heads = await options.shelf.of(rooms)
    if (!heads.ok) return null
    const things = []
    for (const { id } of heads.value) {
      const found = await options.shelf.thing(id)
      // Erased since the list was read.
      if (!found.ok && found.failure._tag === 'UnknownThing') continue
      if (!found.ok) return null
      const { body, data, room, revision: _revision, openedAt: _openedAt, ...thing } = found.value
      const versions = []
      if (thing.kind === 'text') {
        const listed = await options.shelf.versions(id)
        if (!listed.ok) return null
        for (const { version } of listed.value) {
          const one = await options.shelf.version(id, version)
          if (one.ok) versions.push(one.value)
          else if (one.failure._tag !== 'UnknownVersion') return null
        }
      }
      things.push({
        ...thing,
        conversationId: room,
        ...(thing.kind === 'text' ? { text: body ?? '', versions } : {}),
        ...(thing.kind === 'page'
          ? { html: body ?? '', data: data === null ? null : (JSON.parse(data) as unknown) }
          : {}),
      })
    }
    return things
  }

  /** The notes of the person and of their agents, whole; `null` when one could not be read. */
  const notesOf = async (person: string, agentIds: readonly string[]) => {
    const roots: NoteRoot[] = [
      { kind: 'person', id: person },
      ...agentIds.map((id) => ({ kind: 'agent', id }) as const),
    ]
    const notes = []
    for (const root of roots) {
      const heads = await options.notes.list(root, '')
      if (!heads.ok) return null
      for (const { path } of heads.value) {
        const found = await options.notes.read(root, path)
        if (!found.ok) return null
        // Erased or moved since the list was read.
        if (found.value === null) continue
        const { text, links, updatedAt } = found.value
        notes.push({
          agentId: root.kind === 'agent' ? root.id : null,
          path,
          text,
          links,
          updatedAt: updatedAt.toISOString(),
        })
      }
    }
    return notes
  }
  /** What the agents of the person planned and watch for; `null` when it could not be read. */
  const plansOf = async (person: string, agentIds: readonly string[]) => {
    const timers = []
    const checks = []
    for (const agentId of agentIds) {
      const [planned, watched] = await Promise.all([
        agents.timers(person, agentId),
        agents.checks(person, agentId),
      ])
      if (!planned.ok || !watched.ok) return null
      for (const { id, note, nextAt, everyMs } of planned.value)
        timers.push({ id, agentId, note, nextAt: nextAt.toISOString(), everyMs })
      for (const { id, note, script, everyMs, createdAt } of watched.value)
        checks.push({ id, agentId, note, script, everyMs, createdAt: createdAt.toISOString() })
    }
    return { timers, checks }
  }
  /** What else is the person's own, without any key or token; `null` when it could not be read. */
  const belongingsOf = async (person: string) => {
    const owner = { kind: 'person', personId: person } as const
    const [gifts, machines, endpoints, servers, defaultModel, banks] = await Promise.all([
      options.gifts.of(person),
      options.machines.machines(person),
      options.machines.endpoints(person),
      options.models.servers(owner),
      options.models.defaultModel(owner),
      options.banks.of(person),
    ])
    if (!gifts.ok || !machines.ok || !endpoints.ok || !servers.ok || !defaultModel.ok || !banks.ok)
      return null
    return {
      // Whoever has the token of a link makes a copy by it.
      copyLinks: gifts.value.map(({ id, agentId, parts, createdAt }) => ({
        id,
        agentId,
        ...parts,
        createdAt: createdAt.toISOString(),
      })),
      machines: machines.value.map(({ id, name, description, visibility, createdAt }) => ({
        id,
        name,
        description,
        visibility,
        createdAt: createdAt.toISOString(),
      })),
      machineServers: endpoints.value.map(({ id, name, url, createdAt }) => ({
        id,
        name,
        url,
        createdAt: createdAt.toISOString(),
      })),
      modelServers: servers.value.map(({ id, name, baseUrl, api, machineId, createdAt }) => ({
        id,
        name,
        baseUrl,
        api,
        machineId,
        createdAt: createdAt.toISOString(),
      })),
      defaultModel: defaultModel.value,
      banks: banks.value.map(({ personId: _person, createdAt, ...bank }) => ({
        ...bank,
        createdAt: createdAt.toISOString(),
      })),
    }
  }

  /** Only a sign-in of the last minutes deletes the account, so an open session found cannot. */
  const signedInNow = (principal: Principal): Refusal | null => {
    const at = principal.kind === 'person' ? principal.signedInAt?.getTime() : undefined
    return at === undefined || now().getTime() - at > FRESH_SIGN_IN_MINUTES * 60_000
      ? new Refusal(
          'SignInAgain',
          `Sign in again, then delete your account within ${FRESH_SIGN_IN_MINUTES} minutes.`,
        )
      : null
  }

  return [
    {
      name: 'read_account',
      kind: 'read',
      right: 'settings.manage',
      description:
        'Read who the person is in Wica: their name, the username others find them by, their theme, the size of their text, their organizations with their role in each, and whether they administer this Wica.',
      input: NOTHING,
      async run(call) {
        return (await account(call)) ?? unavailable()
      },
    },
    {
      name: 'read_file_space',
      kind: 'read',
      right: 'settings.manage',
      description:
        'Read how much the files Wica keeps for the person take, in bytes, and the most they may take. `space` is null when this Wica sets no limit. Call it when a file was refused for lack of room, or when they ask what they use.',
      input: NOTHING,
      async run({ person }) {
        const space = await options.files.space(person)
        return space.ok ? ({ space: space.value } satisfies FileSpaceView) : unavailable()
      },
    },
    {
      name: 'set_theme',
      kind: 'change',
      right: 'settings.manage',
      description:
        'Choose how Wica looks for the person on every device: light, dark, or as their system is.',
      input: object({ theme: oneOf(THEMES, 'The theme.') }, ['theme']),
      async run({ person }, { theme }) {
        if (theme !== 'light' && theme !== 'dark' && theme !== 'system')
          return new Refusal('InvalidRequest')
        const set = await people.show(person, { theme })
        if (!set.ok) return unavailable()
        return set.value ? null : new Refusal('UnknownPerson')
      },
    },
    {
      name: 'set_text_size',
      kind: 'change',
      right: 'settings.manage',
      description:
        'Choose how big the text of Wica is for the person on every device, from `usual` to `largest`. When they say that they read with difficulty or that the text is small, take the size after the one read_account gives, then ask whether it suits them.',
      input: object({ size: oneOf(TEXT_SIZES, 'The size of the text.') }, ['size']),
      async run({ person }, input) {
        const textSize = TEXT_SIZES.find((size) => size === input.size)
        if (textSize === undefined) return new Refusal('InvalidRequest')
        const set = await people.show(person, { textSize })
        if (!set.ok) return unavailable()
        return set.value ? null : new Refusal('UnknownPerson')
      },
    },
    {
      name: 'set_language',
      kind: 'change',
      right: 'settings.manage',
      description:
        'Choose the language Wica speaks to the person on every device: English, French, or the one of each device. It changes the texts of Wica, not the language you answer in.',
      input: object({
        language: oneOf(LANGUAGE_CHOICES, 'The language; `system` for the one of each device.'),
        system: oneOf(
          LANGUAGES,
          "The language of the person's device, which only Wica's own page can tell: leave it out.",
        ),
      }),
      async run({ person }, { language, system }) {
        const chosen = LANGUAGE_CHOICES.find((it) => it === language)
        if (language !== undefined && chosen === undefined) return new Refusal('InvalidRequest')
        if (system !== undefined && !isLanguage(system)) return new Refusal('InvalidRequest')
        if (chosen === undefined && system === undefined) return new Refusal('InvalidRequest')
        const set = await people.show(person, {
          ...(chosen === undefined ? {} : { language: chosen }),
          ...(system === undefined ? {} : { systemLanguage: system }),
        })
        if (!set.ok) return unavailable()
        return set.value ? null : new Refusal('UnknownPerson')
      },
    },
    {
      // Setup shows once: finishing or skipping it ends it for good, on every device.
      name: 'finish_setup',
      kind: 'change',
      right: 'settings.manage',
      description: 'End the setup of the first visit of the person, which then never shows again.',
      input: NOTHING,
      async run(call) {
        const ended = await people.endSetup(call.person, now())
        if (!ended.ok) return unavailable()
        if (!ended.value) return new Refusal('UnknownPerson')
        return (await account(call)) ?? unavailable()
      },
    },
    {
      name: 'delete_my_account',
      kind: 'erases',
      right: 'settings.manage',
      agrees: signedInNow,
      description:
        'Delete the account of the person and everything it holds, for good: their conversations, agents, skills, machines, services and settings.',
      input: NOTHING,
      async run({ principal, person }) {
        const refused = await refusedToGuests(person)
        if (refused !== null) return refused
        if (!options.erasure) return new Refusal('NotOffered')
        // An agent's call runs at the moment its person agrees, which needed the recent sign-in.
        const stale = isInterface(principal) ? signedInNow(principal) : null
        if (stale) return stale
        const erased = await options.erasure.eraseAccount(person)
        if (erased.ok) return null
        const tag = erased.failure._tag
        return tag === 'LastOwner'
          ? new Refusal(
              'LastOwner',
              'You are the only owner of an organization: give it another owner first.',
            )
          : tag === 'LastAdministrator'
            ? new Refusal(
                'LastAdministrator',
                'You are the only administrator of this Wica: name another administrator first.',
              )
            : unavailable()
      },
    },
    {
      name: 'list_accepted_texts',
      kind: 'read',
      right: 'settings.manage',
      description:
        "List the association's texts the person accepted, with the version and the date.",
      input: NOTHING,
      async run({ person }) {
        const found = await answers(person)
        if (!found.ok) return unavailable()
        return {
          answers: found.value.map((a): ConsentAnswerView => ({
            consentId: a.consentId,
            version: a.version,
            acceptedAt: a.acceptedAt.toISOString(),
          })),
        }
      },
    },
    {
      // Everything the account holds, as one ZIP file, the trash included: never a secret's value, a
      // password, a token, a key or a hash of one. An agent gets its address to give the person,
      // since a conversation cannot hold them all.
      name: 'export_my_data',
      kind: 'read',
      right: seesAll,
      description:
        'Give the person the address that downloads everything their account holds, as one file.',
      input: NOTHING,
      async run(call) {
        const { person } = call
        if (call.from) return { download: apiPaths.myExport() }
        const view = await account(call)
        if (view === null) return unavailable()
        const viewer = await orgs.viewer(person)
        if (!viewer.ok) return unavailable()
        const [
          everything,
          notifications,
          permissions,
          skills,
          keys,
          connectors,
          secrets,
          accepted,
          buttons,
        ] = await Promise.all([
          agents.everything(person),
          agents.notificationSettings(person),
          options.permissions.ofPerson(person),
          options.skills.ownedBy(person),
          options.apiKeys.list(person),
          options.connectors.visibleTo({
            personId: person,
            organizationIds: [...viewer.value.organizations.keys()],
          }),
          options.secrets
            ? options.secrets.list({ kind: 'person', personId: person })
            : ({ ok: true, value: [] } as const),
          answers(person),
          options.buttons.of(person),
        ])
        if (
          !everything.ok ||
          !notifications.ok ||
          !permissions.ok ||
          !skills.ok ||
          !keys.ok ||
          !connectors.ok ||
          !secrets.ok ||
          !accepted.ok ||
          !buttons.ok
        )
          return unavailable()
        const rooms = everything.value.map(({ id }) => id)
        // A seat has the notes of its agent, and a conversation without agent has none.
        const own = everything.value.filter(({ agent }) => agent === 'agent').map(({ id }) => id)
        const [files, shown, shelf, notes, plans, belongings] = await Promise.all([
          options.files.of(rooms),
          options.shown(person),
          shelvesOf(rooms),
          notesOf(person, own),
          plansOf(person, own),
          belongingsOf(person),
        ])
        if (!files.ok || !shown.ok || shelf === null) return unavailable()
        if (notes === null || plans === null || belongings === null) return unavailable()
        const conversations = []
        for (const agent of everything.value) {
          const journals = []
          for (let n = 0; n <= agent.rewrites; n++) {
            const read = await options.log.snapshot(
              options.conversationStream(journalId(agent.id, n)),
            )
            if (!read.ok) return unavailable()
            journals.push(
              read.value.entries
                .map((entry) => entry.value as ConversationEntry)
                .toSorted((a, b) => a.seq - b.seq)
                .map((entry) => entry.item),
            )
          }
          conversations.push(conversationOf(agent, journals.at(-1) ?? [], journals.slice(0, -1)))
        }

        const { confirmationsSent: _sent, testedAt: _testedAt, ...kept } = notifications.value
        const notificationSettings = { ...kept, targets: kept.targets.map(exportedTarget) }
        const at = now()
        // The conversations come without them from the log; a note or a timer may hold one too.
        const file = {
          conversations,
          ...shown.value.value({
            exportedAt: at.toISOString(),
            account: view,
            consents: accepted.value.map((a) => ({ ...a, acceptedAt: a.acceptedAt.toISOString() })),
            shelf,
            notes,
            ...plans,
            ...belongings,
            buttons: buttons.value,
            notificationSettings,
            permissions: permissions.value,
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
                ({ placement: { owner } }) => owner.kind === 'person' && owner.personId === person,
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
          }),
        }
        /** The files, then what describes the account, which says of each file whether it is here. */
        const entries = async function* (): AsyncGenerator<ZipEntry> {
          const described = []
          for (const stored of files.value) {
            const opened = await options.files.open(stored)
            // A download that breaks off says that something is missing, which a gap would not.
            if (!opened.ok) throw new Error('a file could not be read', { cause: opened.failure })
            const path = `files/${stored.id}-${stored.name.replaceAll(/[<>:"|?*]/gu, '_')}`
            if (opened.value !== null)
              yield { name: path, body: shown.value.bytes(stored, opened.value) }
            described.push({
              id: stored.id,
              conversationId: stored.conversationId,
              origin: stored.origin,
              name: stored.name,
              mediaType: stored.mediaType,
              createdAt: stored.createdAt.toISOString(),
              // Removed since the export began, or lost by the store.
              path: opened.value === null ? null : path,
            })
          }
          const text = JSON.stringify({ ...file, files: described }, null, 2)
          yield { name: 'wica.json', body: new Blob([text]).stream() }
        }
        return {
          name: `wica-${at.toISOString().slice(0, 10)}.zip`,
          body: zipped(entries()),
        } satisfies ExportedFile
      },
    },
  ]
}
