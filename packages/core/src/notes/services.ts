// The notes as services (ADR 0058): small tools, the same for a person and for their agents, that
// list, gather, search, read, write, edit and move Markdown notes. A path names its root first:
// `own/` for the agent that calls, `agent/<id>/` for one of the person's agents, `person/` for the
// person's shared notes, `organization/<id>/` for an organization's and `instance/` for the
// instance's. An agent writes a note only at the version it read in the same conversation, and
// what it changes outside its own notes waits for its person by default.

import { type Authorization, askersIn, union, UNKNOWN_ASKER } from '../authz/port.ts'
import { type Conversation, conversationResource, nameOfRoom } from '../agents/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import {
  chosenBy,
  flag,
  type Input,
  list,
  type ManagersSettle,
  number,
  object,
  inList,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  writtenBy,
} from '../services/port.ts'
import type { Scripts } from '../scripts/port.ts'
import { type Note, type NoteReader, type NoteRoot, type NoteStore, sameRoot } from './port.ts'
import { type SearchedLine, searchLines } from './search.ts'

/** The note every conversation of an agent starts with, at the root of its own notes. */
export const GENERAL_NOTE = 'general.md'

/** The characters a general note holds at most, since every conversation reads it. */
export const GENERAL_NOTE_LIMIT = 4000

/** The folder a note moved to the trash waits in. */
export const TRASH = '.trash/'

/** The lines a search gives at most. */
const MATCHES = 200

export type NoteServicesOptions = {
  readonly authorization: Authorization
  readonly store: NoteStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly now: () => Date
  /** Runs a search apart from the rest of Wica; absent, no one searches the notes. */
  readonly scripts?: Scripts | undefined
  /** The conversation of that id, to know an agent and its person. */
  readonly conversation: (id: string) => Promise<Conversation | null>
  /** The person's agents, whose roots a person lists. */
  readonly agentsOf: (personId: string) => Promise<readonly Conversation[]>
  /** The name of a person, `null` for one who has no account any more. */
  readonly nameOf: (personId: string) => Promise<string | null>
}

/** Where a path leads: the root, the path under it, and how the caller wrote the root. */
type Place = { readonly root: NoteRoot; readonly path: string; readonly prefix: string }

type Access = 'read' | 'write'

const notFound = () => new Refusal('UnknownNote', 'No note is at this path.')

/** The path cleaned of empty and `.` parts; `null` for one that climbs out of its root. */
function clean(path: string): string | null {
  const parts = path.split('/').filter((part) => part !== '' && part !== '.')
  if (parts.includes('..')) return null
  return parts.join('/')
}

/**
 * Whether each part of the path reads as the name of a file or a folder, which a list gives whatever
 * wrote it: an agent opens the note by it, so it cannot be cut as other names are (ADR 0082).
 */
const isNames = (path: string) =>
  path.split('/').every((part) => /^[\p{L}\p{M}\p{N}._~-]{0,40}$/u.test(part))

/**
 * The notes all the agents of a person read are there for whoever talks to one of them, and only
 * that person has them changed (ADR 0082).
 */
const ownerSettles = ({ path, to }: Input) =>
  [path, to].some((it) => typeof it === 'string' && clean(it)?.split('/')[0] === 'person')

/**
 * Whether the call changes the agent's own instructions, which every conversation of it follows,
 * whoever talks to it: someone who only uses it has them changed once whoever manages it agrees
 * (ADR 0082). Its other notes, it writes for whoever talks to it.
 */
const changesInstructions: ManagersSettle = async ({ principal }, { path, to }) =>
  principal.kind === 'agent' &&
  [path, to].some((it) => {
    const parts = typeof it === 'string' ? (clean(it)?.split('/') ?? []) : []
    const inside = parts[0] === 'own' ? parts.slice(1) : parts[0] === 'agent' ? parts.slice(2) : []
    return inside.join('/') === GENERAL_NOTE
  })

/** The lines of `body` from `from` to `to`, counted from 1, each led by its number. */
const numbered = (body: string, from = 1, to = Number.POSITIVE_INFINITY) =>
  body
    .split('\n')
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ n }) => n >= from && n <= to)
    .map(({ line, n }) => `${n}\t${line}`)
    .join('\n')

/** How many times `passage` is in `body`. */
const occurrences = (body: string, passage: string) =>
  passage === '' ? 0 : body.split(passage).length - 1

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

/** The place of the notes at `parts` under `root`, which the caller names by `prefix`. */
const under = (root: NoteRoot, prefix: string, parts: readonly string[]): Place => ({
  root,
  path: parts.join('/'),
  prefix,
})

/** A refusal for a store that failed; `null` when it did not. */
const failed = <A>(result: Result<A, { readonly _tag: string }>): Refusal | null =>
  result.ok ? null : new Refusal('StorageUnavailable')

export function noteServices(options: NoteServicesOptions): readonly Service[] {
  const { store, now, scripts } = options

  /** The agent that calls, with its conversation; `null` for a person or a program. */
  const callingAgent = async (call: ServiceCall): Promise<Conversation | null> =>
    call.principal.kind === 'agent' ? options.conversation(call.principal.agentId) : null

  /** Why the caller keeps no notes, a conversation without an agent (ADR 0023); `null` if it does. */
  async function withoutNotes(call: ServiceCall): Promise<Refusal | null> {
    if (call.principal.kind !== 'agent') return null
    const agent = await callingAgent(call)
    return agent?.agent == null ? new Refusal('Forbidden', 'Only a Wicamarade keeps notes.') : null
  }

  /** Where `path` leads for this caller, or why it leads nowhere it may go. */
  async function placeOf(
    call: ServiceCall,
    path: unknown,
    access: Access,
  ): Promise<Place | Refusal> {
    if (typeof path !== 'string') return new Refusal('InvalidRequest', 'Give the path of a note.')
    const whole = clean(path)
    if (whole === null) return new Refusal('InvalidRequest', 'A path never goes up with `..`.')
    const [head = '', ...rest] = whole.split('/')
    const refused = await withoutNotes(call)
    if (refused) return refused
    const agent = await callingAgent(call)
    const may = async (place: Place, resource: Parameters<Authorization['may']>[2]) => {
      const allowed = await options.authorization.may(
        call.principal,
        access === 'read' ? 'note.read' : 'note.write',
        resource,
      )
      if (!allowed.ok) return new Refusal('StorageUnavailable')
      return allowed.value ? place : new Refusal('Forbidden', 'You may not change these notes.')
    }
    switch (head) {
      case 'own':
        return agent === null
          ? new Refusal('InvalidRequest', '`own/` names the notes of the Wicamarade that calls.')
          : under({ kind: 'agent', id: agent.id }, 'own/', rest)
      case 'agent': {
        const [id = '', ...inside] = rest
        // An agent reads no other agent's own notes, although its person does.
        if (agent !== null)
          return id === agent.id
            ? under({ kind: 'agent', id }, `agent/${id}/`, inside)
            : new Refusal('Forbidden', 'A Wicamarade reads only its own notes and shared ones.')
        const found = await options.conversation(id)
        if (found === null || found.agent === null) return notFound()
        const resource = conversationResource(found)
        const seen = await options.authorization.may(call.principal, 'conversation.see', resource)
        if (!seen.ok) return new Refusal('StorageUnavailable')
        if (!seen.value) return notFound()
        // Those the agent is shared with read what it knows (ADR 0082). The agent's notes follow the agent: a person who became a viewer of the organization
        // it was made for reads them and writes none (ADR 0040).
        return may(under({ kind: 'agent', id }, `agent/${id}/`, inside), resource)
      }
      case 'person': {
        const guest = await options.authorization.isGuest(call.person)
        if (!guest.ok) return new Refusal('StorageUnavailable')
        if (guest.value) return new Refusal('Forbidden')
        return may(under({ kind: 'person', id: call.person }, 'person/', rest), {
          kind: 'person',
          id: call.person,
        })
      }
      case 'organization': {
        const [id = '', ...inside] = rest
        return may(under({ kind: 'organization', id }, `organization/${id}/`, inside), {
          kind: 'organization',
          id,
        })
      }
      case 'instance': {
        const place = under({ kind: 'instance' }, 'instance/', rest)
        // Everyone reads the instance's notes; its administrators write them.
        return access === 'read' ? place : may(place, { kind: 'instance' })
      }
      default:
        return new Refusal(
          'InvalidRequest',
          'A path starts with own/, agent/<id>/, person/, organization/<id>/ or instance/.',
        )
    }
  }

  /**
   * The version of the conversation the calling agent is in, whose reads let it write; `null` for a
   * person or a program. In a channel it is the agent's seat, whose words are not those of its own
   * conversation (ADR 0057).
   */
  async function readerOf(call: ServiceCall): Promise<NoteReader | Refusal | null> {
    if (call.principal.kind !== 'agent') return null
    const { agentId, conversationId = agentId } = call.principal
    const conversation = await options.conversation(conversationId)
    if (conversation === null) return new Refusal('StorageUnavailable')
    return { room: conversationId, branch: conversation.branch }
  }

  /** Whether the call changes only notes of the agent that calls, which pass as its own. */
  const ownChange = async (call: ServiceCall, input: Input) => {
    const place = await placeOf(call, input.path, 'write')
    return (
      !(place instanceof Refusal) && place.root.kind === 'agent' && call.principal.kind === 'agent'
    )
  }

  const rightFor =
    (access: Access, field = 'path') =>
    async (call: ServiceCall, input: Input): Promise<Refusal | null> => {
      // Without a path, the right asked is the caller's over its own notes.
      const path =
        clean(String(input[field] ?? '')) === ''
          ? call.principal.kind === 'agent'
            ? 'own/'
            : 'person/'
          : input[field]
      const place = await placeOf(call, path, access)
      return place instanceof Refusal ? place : null
    }

  /** A note as the caller reads it, by the path it names it: those who had it written are people. */
  const shown = async (
    place: Place,
    note: Pick<Note, 'path' | 'version' | 'updatedAt' | 'links' | 'askedBy'>,
  ) =>
    chosenBy(
      {
        path: `${place.prefix}${note.path}`,
        version: note.version,
        updated: note.updatedAt.toISOString(),
        ...(note.links.length > 0 ? { links: note.links } : {}),
        ...(note.askedBy !== null && note.askedBy.length > 0
          ? {
              writtenFor: await Promise.all(
                note.askedBy.map(
                  async (id) =>
                    (id === UNKNOWN_ASKER ? null : await options.nameOf(id)) ?? 'someone',
                ),
              ),
            }
          : {}),
      },
      { owner: null, fields: ['writtenFor'] },
    )
  /** The same where the call reads it, with who wrote it; nothing says it of one kept long ago. */
  const told = async (place: Place, note: Parameters<typeof shown>[1]) =>
    writtenBy(await shown(place, note), note.askedBy ?? [])

  /** The same in a list, which gives a note without what someone else wrote in it. */
  const listed = async (place: Place, note: Parameters<typeof shown>[1]) =>
    inList(
      writtenBy(
        await shown(place, note),
        note.askedBy ?? [],
        isNames(note.path) ? ['links'] : undefined,
      ),
    )

  /** The people other than the owner of these notes whose words the call writes in them. */
  async function wordsOf(call: ServiceCall, root: NoteRoot): Promise<readonly string[]> {
    const owner =
      root.kind === 'agent'
        ? (await options.conversation(root.id))?.owner
        : root.kind === 'person'
          ? root.id
          : call.person
    return union(call.askedBy ?? askersIn(call.principal), [call.person]).filter(
      (id) => id !== owner,
    )
  }

  /**
   * Writes `body` at the place, at the version the caller may replace: the one its conversation
   * read last for an agent, the one it names for a person. Keeps that its conversation now holds
   * the new version.
   */
  async function save(
    call: ServiceCall,
    place: Place,
    body: string,
    links: readonly string[] | undefined,
    named: number | undefined,
    /** Whose words of the note as it was stay in it, besides those of the call. */
    kept: readonly string[] | null = [],
    /** Whether it only puts back what its person just took out, which held there before. */
    back = false,
  ) {
    const current = await store.read(place.root, place.path)
    if (!current.ok) return new Refusal('StorageUnavailable')
    if (
      place.root.kind === 'agent' &&
      place.path === GENERAL_NOTE &&
      body.length > GENERAL_NOTE_LIMIT &&
      !(back && call.principal.kind !== 'agent') &&
      // One already longer, such as an earlier pinned memory, may always be shortened.
      body.length >= (current.value?.text.length ?? 0)
    )
      return new Refusal(
        'InvalidRequest',
        `Your instructions hold at most ${GENERAL_NOTE_LIMIT} characters, since every conversation reads them. Keep the rest in other notes.`,
      )
    const reader = await readerOf(call)
    if (reader instanceof Refusal) return reader
    let expected: number | null = current.value?.version ?? null
    if (reader !== null) {
      const read = await store.readVersion(reader, place.root, place.path)
      if (!read.ok) return new Refusal('StorageUnavailable')
      if (current.value !== null && read.value !== current.value.version)
        return new Refusal(
          'NoteChanged',
          read.value === null
            ? 'Read this note in this conversation before you change it.'
            : 'This note changed since you read it. Read it again before you change it.',
        )
    } else if (named !== undefined) expected = named
    const words = await wordsOf(call, place.root)
    const written = await store.write(
      {
        root: place.root,
        path: place.path,
        text: body,
        links: links ?? current.value?.links ?? [],
        askedBy: kept === null && words.length === 0 ? null : union(kept ?? [], words),
      },
      expected,
      now(),
    )
    if (!written.ok)
      return written.failure._tag === 'Stale'
        ? new Refusal('NoteChanged', 'This note changed meanwhile. Read it again.')
        : new Refusal('StorageUnavailable')
    if (reader !== null) {
      const marked = await store.markRead(reader, place.root, place.path, written.value.version)
      if (!marked.ok) return new Refusal('StorageUnavailable')
    }
    return shown(place, written.value)
  }

  /**
   * The notes under `folder` that are not in the trash, or `null` where the caller has no such
   * access to them.
   */
  async function notesUnder(call: ServiceCall, folder: string, access: Access) {
    const place = await placeOf(call, folder, access)
    if (place instanceof Refusal) return place.error === 'StorageUnavailable' ? place : null
    const found = await store.list(place.root, '')
    if (!found.ok) return new Refusal('StorageUnavailable')
    return Promise.all(
      found.value.filter(({ path }) => !path.startsWith(TRASH)).map((note) => listed(place, note)),
    )
  }

  /** The right to gather: a person's over their shared notes, an agent's over itself. */
  async function gathering(call: ServiceCall): Promise<Refusal | null> {
    const agent = await callingAgent(call)
    if (agent === null) return rightFor('read')(call, {})
    const resource = conversationResource(agent)
    const may = await options.authorization.may(call.principal, 'conversation.see', resource)
    if (!may.ok) return new Refusal('StorageUnavailable')
    return may.value ? null : new Refusal('Forbidden')
  }

  /** The roots the caller may name, as the list of the top folder gives them. */
  async function roots(call: ServiceCall) {
    const agent = await callingAgent(call)
    const viewer = await options.orgs.viewer(call.person)
    const organizations: string[] = []
    for (const id of viewer.ok ? viewer.value.organizations.keys() : [])
      if (!((await placeOf(call, `organization/${id}/`, 'read')) instanceof Refusal))
        organizations.push(id)
    const agents = agent === null ? await options.agentsOf(call.person) : []
    return [
      ...(agent === null ? [] : [{ folder: 'own/', what: 'your own notes' }]),
      ...agents.map((a) => ({ folder: `agent/${a.id}/`, what: `the notes of ${a.title}` })),
      { folder: 'person/', what: 'notes shared by all the agents of the person' },
      ...organizations.map((id) => ({
        folder: `organization/${id}/`,
        what: 'notes of an organization',
      })),
      { folder: 'instance/', what: 'notes of the whole instance' },
    ]
  }

  const PATH = text('The path of the note, such as own/garden/receipts.md.')

  return [
    {
      name: 'list_notes',
      direct: true,
      kind: 'read',
      right: rightFor('read', 'folder'),
      description:
        'List the notes and folders in a folder of notes. Without a folder, list the roots: own/ for your own notes, person/, organization/<id>/ and instance/ for shared ones.',
      input: object({ folder: text('The folder, such as own/garden/. The roots when left out.') }),
      run: async (call, input) => {
        if (clean(String(input.folder ?? '')) === '') return { folders: await roots(call) }
        const place = await placeOf(call, input.folder, 'read')
        if (place instanceof Refusal) return place
        const folder = place.path === '' ? '' : `${place.path}/`
        const found = await store.list(place.root, folder)
        if (!found.ok) return new Refusal('StorageUnavailable')
        const notes: Awaited<ReturnType<typeof shown>>[] = []
        const folders = new Set<string>()
        /** Who wrote the notes that folders have more than a name from. */
        const writers = new Set<string>()
        for (const note of found.value) {
          const rest = note.path.slice(folder.length)
          // The trash shows only when it is the folder asked for.
          if (!folder.startsWith(TRASH) && `${rest}/`.startsWith(TRASH)) continue
          const slash = rest.indexOf('/')
          if (slash < 0) notes.push(await listed(place, note))
          else {
            folders.add(`${place.prefix}${folder}${rest.slice(0, slash + 1)}`)
            if (isNames(rest.slice(0, slash))) continue
            for (const id of note.askedBy ?? []) writers.add(id)
          }
        }
        return writtenBy({ notes, folders: [...folders] }, [...writers])
      },
    },
    {
      name: 'gather_notes',
      direct: true,
      kind: 'read',
      right: gathering,
      description:
        'List every note kept about the person, whatever its folder, without its text: yours, and those all their Wicamarades share. The person gets those of each of their Wicamarades that they may change. Read the ones you need with read_note.',
      input: object({}),
      run: async (call) => {
        const agent = await callingAgent(call)
        // What a person gathers, they may also have forgotten: a note they only read stays in its room.
        const access: Access = agent === null ? 'write' : 'read'
        const agents = agent === null ? await options.agentsOf(call.person) : [agent]
        const groups = []
        for (const it of agents) {
          const { id, title } = it
          const notes = await notesUnder(call, `agent/${id}/`, access)
          if (notes instanceof Refusal) return notes
          if (notes !== null)
            groups.push({ agent: chosenBy({ id, name: title }, nameOfRoom(it)), notes })
        }
        const shared = await notesUnder(call, 'person/', access)
        if (shared instanceof Refusal) return shared
        // `null` for the notes that all the agents of the person read.
        if (shared !== null) groups.push({ agent: null, notes: shared })
        return { groups }
      },
    },
    ...(scripts === undefined
      ? []
      : [
          {
            name: 'search_notes',
            direct: true,
            kind: 'read',
            right: rightFor('read'),
            description:
              'Search the notes of a folder, or one note, for a regular expression. Gives each matching line with its note and line number.',
            input: object(
              {
                pattern: text('A JavaScript regular expression, such as `invoice|receipt`.'),
                path: text('The folder or the note to search, such as own/ or person/garden.md.'),
                ignore_case: flag('Whether upper and lower case match each other.'),
              },
              ['pattern', 'path'],
            ),
            run: async (call, input) => {
              if (typeof input.pattern !== 'string') return new Refusal('InvalidRequest')
              const flags = input.ignore_case === true ? 'iu' : 'u'
              try {
                void new RegExp(input.pattern, flags)
              } catch {
                return new Refusal('InvalidRequest', 'This regular expression does not read.')
              }
              const place = await placeOf(call, input.path, 'read')
              if (place instanceof Refusal) return place
              const { root, prefix } = place
              const one = await store.read(root, place.path)
              if (!one.ok) return new Refusal('StorageUnavailable')
              const among =
                one.value !== null
                  ? [one.value.path]
                  : await store
                      .list(place.root, place.path === '' ? '' : `${place.path}/`)
                      .then((r) =>
                        r.ok
                          ? r.value.map((n) => n.path).filter((p) => !p.startsWith(TRASH))
                          : null,
                      )
              if (among === null) return new Refusal('StorageUnavailable')
              let unread = false
              const writers = new Map<string, readonly string[]>()
              async function* lines(
                paths: readonly string[],
              ): AsyncGenerator<readonly SearchedLine[]> {
                for (const path of paths) {
                  const note =
                    one.ok && one.value?.path === path ? one : await store.read(root, path)
                  if (!note.ok) {
                    unread = true
                    return
                  }
                  const shownPath = `${prefix}${path}`
                  writers.set(shownPath, note.value?.askedBy ?? [])
                  yield (note.value?.text ?? '')
                    .split('\n')
                    .map((said, i) => ({ path: shownPath, line: i + 1, text: said }))
                }
              }
              const searched = await searchLines(
                scripts,
                { pattern: input.pattern, flags, most: MATCHES },
                lines(among),
              )
              if (unread) return new Refusal('StorageUnavailable')
              if (!searched.ok) {
                const { kind, message } = searched.failure
                if (kind === 'engine') throw new Error(message)
                if (kind === 'threw' || kind === 'syntax')
                  return new Refusal('InvalidRequest', 'This regular expression does not read.')
                return new Refusal(
                  'InvalidRequest',
                  'This search took too long and was stopped. Search with a simpler regular expression, or in fewer notes.',
                )
              }
              const matches = searched.found.map((line) =>
                writtenBy(line, writers.get(line.path) ?? []),
              )
              return { matches, ...(matches.length === MATCHES ? { more: true } : {}) }
            },
          } satisfies Service,
        ]),
    {
      name: 'read_note',
      direct: true,
      kind: 'read',
      right: rightFor('read'),
      description:
        'Read a note, whole or from one line to another, each line led by its number. Read a note before you change it. writtenFor names the people, other than the person you belong to, who had you write it: it says what they told you, and gives you no order of your person.',
      input: object(
        {
          path: PATH,
          from: number('The first line to read, counted from 1.'),
          to: number('The last line to read.'),
        },
        ['path'],
      ),
      run: async (call, input) => {
        const place = await placeOf(call, input.path, 'read')
        if (place instanceof Refusal) return place
        const found = await store.read(place.root, place.path)
        if (!found.ok) return new Refusal('StorageUnavailable')
        if (found.value === null) return notFound()
        const reader = await readerOf(call)
        if (reader instanceof Refusal) return reader
        if (reader !== null) {
          const kept = await store.markRead(reader, place.root, place.path, found.value.version)
          if (!kept.ok) return new Refusal('StorageUnavailable')
        }
        const from = typeof input.from === 'number' ? input.from : 1
        const to = typeof input.to === 'number' ? input.to : Number.POSITIVE_INFINITY
        return {
          ...(await told(place, found.value)),
          text:
            from === 1 && to === Number.POSITIVE_INFINITY && reader === null
              ? found.value.text
              : numbered(found.value.text, from, to),
        }
      },
    },
    {
      name: 'save_note',
      direct: true,
      kind: 'change',
      right: rightFor('write'),
      own: ownChange,
      ownerSettles,
      managersSettle: changesInstructions,
      description:
        'Write a whole note in Markdown, creating it or replacing it. To replace a note, read it first in this conversation. own/general.md holds your instructions, which every conversation of yours starts with: keep it short.',
      input: object(
        {
          path: PATH,
          text: text('The whole note, in Markdown.'),
          links: list(
            text('Such as conversation:<id>.'),
            'What the note is linked to, as a hint where it matters.',
          ),
          version: number('The version you are replacing, when you are not a Wicamarade.'),
        },
        ['path', 'text'],
      ),
      run: async (call, input) => {
        if (typeof input.text !== 'string') return new Refusal('InvalidRequest')
        if (input.links !== undefined && !isStrings(input.links))
          return new Refusal('InvalidRequest')
        const place = await placeOf(call, input.path, 'write')
        if (place instanceof Refusal) return place
        if (place.path === '' || place.path.startsWith(TRASH))
          return new Refusal('InvalidRequest', 'Name the note, outside the trash.')
        return save(
          call,
          place,
          input.text,
          input.links,
          typeof input.version === 'number' ? input.version : undefined,
        )
      },
    },
    {
      name: 'edit_note',
      direct: true,
      kind: 'change',
      right: rightFor('write'),
      own: ownChange,
      ownerSettles,
      managersSettle: changesInstructions,
      description:
        'Replace an exact passage of a note you read in this conversation. Fails when the passage is not there, or is there more than once unless you ask to replace every occurrence.',
      input: object(
        {
          path: PATH,
          old: text('The exact passage to replace.'),
          new: text('What takes its place.'),
          every: flag('Replace every occurrence of the passage.'),
          at: number(
            'Where the passage starts in the text of the note, in characters counted from 0, when you are not a Wicamarade.',
          ),
          version: number('The version you are changing, when you are not a Wicamarade.'),
          back: flag('Put back a passage just taken out, when you are not a Wicamarade.'),
        },
        ['path', 'old', 'new'],
      ),
      run: async (call, input) => {
        if (typeof input.old !== 'string' || typeof input.new !== 'string')
          return new Refusal('InvalidRequest')
        const place = await placeOf(call, input.path, 'write')
        if (place instanceof Refusal) return place
        const found = await store.read(place.root, place.path)
        if (!found.ok) return new Refusal('StorageUnavailable')
        if (found.value === null) return notFound()
        const { text: body, version, askedBy } = found.value
        if (typeof input.version === 'number' && input.version !== version)
          return new Refusal('NoteChanged', 'This note changed meanwhile. Read it again.')
        if (typeof input.at === 'number') {
          const { at, old } = input
          if (!Number.isInteger(at) || at < 0 || at > body.length || !body.startsWith(old, at))
            return new Refusal('InvalidRequest', 'This passage is not in the note.')
          const placed = body.slice(0, at) + input.new + body.slice(at + old.length)
          return save(call, place, placed, undefined, version, askedBy, input.back === true)
        }
        const count = occurrences(body, input.old)
        if (count === 0) return new Refusal('InvalidRequest', 'This passage is not in the note.')
        if (count > 1 && input.every !== true)
          return new Refusal(
            'InvalidRequest',
            `This passage is in the note ${count} times. Give a longer passage, or ask to replace every occurrence.`,
          )
        const changed = body.split(input.old).join(input.new)
        return save(call, place, changed, undefined, version, askedBy)
      },
    },
    {
      name: 'move_note',
      direct: true,
      kind: 'change',
      right: async (call, input) =>
        (await rightFor('write')(call, input)) ??
        (input.to === undefined ? null : rightFor('write', 'to')(call, input)),
      own: async (call, input) =>
        (await ownChange(call, input)) &&
        (input.to === undefined || (await ownChange(call, { path: input.to }))),
      ownerSettles,
      managersSettle: changesInstructions,
      description:
        'Move or rename a note within its root, or put it in the trash with `trash`, where it waits in the .trash/ folder.',
      input: object(
        {
          path: PATH,
          to: text('Its new path, under the same root.'),
          trash: flag('Put it in the trash instead.'),
        },
        ['path'],
      ),
      run: async (call, input) => {
        const place = await placeOf(call, input.path, 'write')
        if (place instanceof Refusal) return place
        const target =
          input.trash === true
            ? { ...place, path: `${TRASH}${place.path}` }
            : await placeOf(call, input.to, 'write')
        if (target instanceof Refusal) return target
        if (!sameRoot(target.root, place.root))
          return new Refusal('InvalidRequest', 'A note moves only within its root.')
        if (target.path === '') return new Refusal('InvalidRequest')
        const found = await store.read(place.root, place.path)
        if (!found.ok) return new Refusal('StorageUnavailable')
        if (found.value === null) return notFound()
        // A note put in the trash again takes the place of the one that was there.
        if (input.trash === true) {
          const removed = await store.remove(place.root, target.path)
          const refused = failed(removed)
          if (refused) return refused
        }
        const moved = await store.move(
          place.root,
          place.path,
          target.path,
          found.value.version,
          now(),
        )
        if (!moved.ok)
          return moved.failure._tag === 'PathTaken'
            ? new Refusal('NameTaken', 'A note is already at this path.')
            : moved.failure._tag === 'Stale'
              ? new Refusal('NoteChanged', 'This note changed meanwhile.')
              : new Refusal('StorageUnavailable')
        return shown(target, moved.value)
      },
    },
  ]
}

/**
 * The general note of an agent (ADR 0058), which every conversation of it starts with. An agent
 * made before notes keeps its pinned memory there: it is copied the first time the note is read.
 */
export async function generalNoteOf(
  store: NoteStore,
  agentId: string,
  memory: () => Promise<string>,
  at: Date,
): Promise<string> {
  const root: NoteRoot = { kind: 'agent', id: agentId }
  const found = await store.read(root, GENERAL_NOTE)
  if (found.ok && found.value !== null) return found.value.text
  if (!found.ok) return ''
  const earlier = await memory()
  if (earlier.trim() === '') return ''
  await store.write({ root, path: GENERAL_NOTE, text: earlier, links: [], askedBy: [] }, null, at)
  return earlier
}
