// The shelf as services (ADR 0073): what the person does on the shelf of a room and what their
// Wicamarades do there, the same things on the same texts. A Wicamarade reaches the shelf of its own
// conversation and those of the channels it is in, and changes them without asking; the shelf of
// another conversation it may read waits for the person.

import type { Item } from '@workers-intelligence-commons/harness'
import type {
  KeptPageView,
  SavedTextView,
  ThingContentView,
  ThingView,
} from '@workers-intelligence-commons/wica-client/api'
import { changesBetween } from '@workers-intelligence-commons/wica-client/merge'
import { readPlace } from '@workers-intelligence-commons/wica-client/passage'
import { seatId } from '@workers-intelligence-commons/wica-client/protocol'
import { type Conversation, conversationResource, journalsOf } from '../agents/port.ts'
import { type Action, askersIn, type Authorization, union, UNKNOWN_ASKER } from '../authz/port.ts'
import { filesFull, type Files, type StoredFile } from '../files/port.ts'
import { picturesOf } from '../look/port.ts'
import {
  chosenBy,
  flag,
  idOf,
  type Input,
  isRecord,
  list,
  number,
  object,
  inList,
  nameOnly,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  placeOf,
  type Reached,
  roomWith,
  writtenBy,
} from '../services/port.ts'
import { viewOf, writerOf } from './view.ts'
import {
  type Shelf,
  type ShelfFailure,
  TEXT_MAX,
  type Thing,
  THINGS_MAX,
  type WholeThing,
  type Writer,
  type WrittenFrom,
} from './port.ts'

export type ShelfServicesOptions = {
  readonly authorization: Pick<Authorization, 'isGuest'>
  readonly shelf: Shelf
  readonly files: Files
  /** The conversation a call names, once its caller may do `action` on it. */
  readonly conversationOf: (
    call: ServiceCall,
    id: unknown,
    action: Action,
  ) => Promise<Conversation | Refusal>
  /** The room of a folder that is itself shared with the caller, once they may do `action` there. */
  readonly sharedFolder: (
    call: ServiceCall,
    folder: { readonly id: string; readonly room: string },
    action: Action,
  ) => Promise<Conversation | Refusal>
  /** What a person is called; `null` when nothing says it. */
  readonly nameOf: (personId: string) => Promise<string | null>
  /** The items of a journal; `null` when the storage did not answer. */
  readonly itemsOf: (journal: string) => Promise<readonly Item[] | null>
  /** Wakes the Wicamarade of a conversation with what a page says; `false` when it failed. */
  readonly message: (
    conversationId: string,
    page: { readonly callId: string; readonly name: string },
    text: string,
    key: string,
    /** Who acted in it. */
    by: readonly string[],
    /** Whose words it holds; `undefined` when the call that showed it says so. */
    from: readonly string[] | undefined,
  ) => Promise<boolean>
  /** Whose words the page a call showed holds, among the items of its journal. */
  readonly askedForPage: (
    items: readonly Item[],
    owner: string,
    callId: string,
  ) => readonly string[] | null
  /** Whose words each of the items of a journal holds, by its identifier. */
  readonly writersIn: (
    items: readonly Item[],
    owner: string,
  ) => ReadonlyMap<string, readonly string[]>
  /** Whether a Wicamarade may read what is said in the conversation. */
  readonly readableBy: (agentId: string, conversation: Conversation) => boolean
  /** The files that items of a journal name. */
  readonly filesIn: (items: readonly Item[]) => Iterable<string>
  /** Characters of a page at most. */
  readonly pageMax: number
  /** Characters of a page's message at most. */
  readonly messageMax: number
}

/** The largest text file whose words a Wicamarade reads whole. */
const READ_FILE_MAX = 200_000

const READABLE = /^(?:text\/|application\/(?:json|xml|yaml|toml|x-ndjson)\b)/u

/** Words as they are looked for, without their capitals and accents. */
const plain = (words: string) => words.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()

const unavailable = () => new Refusal('StorageUnavailable')
const unknown = () => new Refusal('UnknownThing', 'Nothing on this shelf has this id.')

/** `own`: whoever reads it is the person whose shelf it is, and nobody else asked. */
function refusalOf(failure: ShelfFailure, own = false): Refusal {
  switch (failure._tag) {
    case 'UnknownThing':
      return unknown()
    case 'NotA':
      return new Refusal(
        'InvalidRequest',
        failure.kind === 'folder' ? 'This is not a folder.' : `This works on a ${failure.kind}.`,
      )
    case 'TooLong':
      return new Refusal('InvalidRequest', `A text holds at most ${TEXT_MAX} characters.`)
    case 'Full':
      return new Refusal(
        'InvalidRequest',
        `This shelf holds ${THINGS_MAX} things, the most it can. Erase some first.`,
      )
    case 'FilesFull':
      return filesFull(failure, own)
    case 'UnknownVersion':
      return new Refusal(
        'ThingChanged',
        'This version is no longer kept. Read the text again, then change it.',
      )
    case 'Passage':
      return new Refusal(
        'InvalidRequest',
        failure.times === 0
          ? 'This passage is not in the text as it is now. Read the text again, then give the passage as it is written there.'
          : `This passage is in the text ${failure.times} times. Give a longer one, or ask to replace every one.`,
      )
    case 'StorageUnavailable':
      return unavailable()
  }
}

/** What a passage became between two versions. */
type Changed = { readonly removed?: string; readonly added?: string }

function changesOf(before: string, after: string): Changed[] {
  const changes: Changed[] = []
  let last: { removed?: string; added?: string } | null = null
  for (const { kind, text: words } of changesBetween(before, after)) {
    if (kind === 'same') {
      last = null
      continue
    }
    if (last === null) changes.push((last = {}))
    last[kind] = (last[kind] ?? '') + words
  }
  return changes
}

const dataOf = (thing: WholeThing) =>
  thing.data === null ? {} : { data: JSON.parse(thing.data) as Record<string, unknown> }

const contentOf = (thing: WholeThing): ThingContentView => ({
  ...viewOf(thing),
  ...(thing.kind === 'text' ? { text: thing.body ?? '' } : {}),
  ...(thing.kind === 'page'
    ? { page: { html: thing.body ?? '', ...dataOf(thing) } satisfies KeptPageView }
    : {}),
})

const TITLE = /<title[^>]*>([^<]{1,200})<\/title>/iu
const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
}
/** The name a page gives itself. */
const titleOf = (html: string): string =>
  TITLE.exec(html)?.[1]?.replaceAll(/&(?:amp|lt|gt|quot|#39|nbsp);/gu, (it) => ENTITIES[it]!) ?? ''

/** The page a call showed, with the last data it was given, among the items of one journal. */
function pageIn(items: readonly Item[], callId: string) {
  let page: { readonly html: string; readonly data?: unknown } | null = null as {
    readonly html: string
    readonly data?: unknown
  } | null
  for (const item of items) {
    if (item.kind !== 'tool_result' && item.kind !== 'tool_outcome') continue
    const display = item.display as Record<string, unknown> | undefined
    if (item.callId === callId && display?.type === 'wica_page' && typeof display.html === 'string')
      page = {
        html: display.html,
        ...(display.data === undefined ? {} : { data: display.data }),
      }
    else if (page && display?.type === 'wica_page_data' && display.page === callId)
      page = { html: page.html, data: display.data }
  }
  return page
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((it) => typeof it === 'string')

const CONVERSATION = text('The conversation whose shelf it is; the one you are in when left out.')
const THING = text('The id of the thing, as list_shelf gives it.')

const isAgent = (call: ServiceCall) => call.principal.kind === 'agent'

const writer = ({ principal }: ServiceCall): Writer =>
  principal.kind === 'agent' ? `agent:${principal.agentId}` : `person:${principal.personId}`

/** Everyone whose words the call carries, whoever the shelf belongs to. */
const wordsIn = ({ principal }: ServiceCall) => union(askersIn(principal), [principal.personId])

const saidBy = ({ principal }: ServiceCall, by: ThingView['by']) =>
  by.kind === 'person'
    ? by.id === principal.personId
      ? 'the person'
      : 'someone else'
    : principal.kind === 'agent' && principal.agentId === by.id
      ? 'you'
      : `the Wicamarade ${by.id}`

const settled = async (done: Promise<{ ok: true } | { ok: false; failure: ShelfFailure }>) => {
  const result = await done
  return result.ok ? null : refusalOf(result.failure)
}

/** Whose the name of a thing is, and who else may have chosen it: whoever writes in its room. */
const nameOf = (room: Conversation, { id, kind, folder }: Thing) => {
  const shared = conversationResource(room).sharedAs
  const within = kind === 'folder' ? id : folder
  return {
    owner: room.owner,
    things: [
      ...(shared ? [{ ...shared, level: 'use' as const }] : []),
      ...(within === null ? [] : [{ kind: 'folder' as const, id: within, level: 'use' as const }]),
    ],
  }
}

/** A thing as its caller reads it in a list: a Wicamarade reads only what tells it something. */
const listed = (call: ServiceCall, room: Conversation, thing: Thing) => {
  const view = viewOf(thing)
  const open = thing.openedAt === null ? {} : { open: true }
  if (!isAgent(call)) return { ...view, ...open }
  const { id, kind, name, folder, version, by, excerpt, file, updatedAt, takenAt } = view
  return chosenBy(
    {
      id,
      kind,
      name,
      ...open,
      ...(folder === null ? {} : { folder }),
      ...(version === 0 ? {} : { version }),
      ...(excerpt === '' ? {} : { begins: excerpt }),
      ...(file === null ? {} : { type: file.mediaType, bytes: file.size }),
      changedBy: saidBy(call, by),
      changed: updatedAt,
      ...(takenAt === null ? {} : { takenOff: takenAt }),
    },
    nameOf(room, thing),
  )
}
/** What a change of a text gives back. */
const saved = (
  call: ServiceCall,
  room: Conversation,
  thing: WholeThing,
  twice: boolean,
  joined: boolean,
) =>
  isAgent(call)
    ? chosenBy(
        {
          id: thing.id,
          name: thing.name,
          version: thing.version,
          ...(twice
            ? {
                note: 'Someone changed the same words meanwhile, so both versions are in the text now, one after the other. Read it and settle with the person which ones stay.',
              }
            : joined
              ? { note: 'What someone else wrote in it meanwhile is kept with yours.' }
              : {}),
        },
        nameOf(room, thing),
      )
    : ({ ...contentOf(thing), text: thing.body ?? '', twice } satisfies SavedTextView)

export function shelfServices(options: ShelfServicesOptions): readonly Service[] {
  const { shelf, files } = options

  const { named: roomOf, reaching } = roomWith(options)

  /**
   * The room of a thing whose folder alone is shared with the caller (ADR 0082): they read what the
   * folder holds, or write in it, and see nothing else of the room.
   */
  async function sharedRoom(
    call: ServiceCall,
    thing: Pick<Thing, 'id' | 'kind' | 'room' | 'folder' | 'takenAt'>,
    action: Action,
  ) {
    const folder = thing.kind === 'folder' ? thing.id : thing.folder
    // What is erased for good is the owner's to erase, and what was taken off is no longer shared.
    if (action === 'conversation.erase' || thing.takenAt !== null) return unknown()
    if (folder === null) return unknown()
    const room = await options.sharedFolder(
      call,
      { id: folder, room: thing.room },
      action === 'conversation.see' ? 'folder.see' : 'folder.write',
    )
    return room instanceof Refusal && room.error === 'UnknownConversation' ? unknown() : room
  }

  /** The thing a call names, once its caller may do `action` in its room. */
  async function thingOf(call: ServiceCall, id: unknown, action: Action) {
    const found = await shelf.thing(idOf(id))
    if (!found.ok) return refusalOf(found.failure)
    const room = await roomOf(call, found.value.room, action)
    const reached =
      room instanceof Refusal && room.error === 'UnknownConversation'
        ? await sharedRoom(call, found.value, action)
        : room
    return reached instanceof Refusal ? reached : { thing: found.value, room: reached }
  }

  /** The room a new text goes to: the one named, or that of a folder shared by itself. */
  async function roomToWriteIn(call: ServiceCall, input: Input) {
    const room = await roomOf(call, input.conversation, 'conversation.talk')
    const outside = room instanceof Refusal && room.error === 'UnknownConversation'
    if (!outside || typeof input.folder !== 'string') return room
    const folder = await thingOf(call, input.folder, 'conversation.talk')
    return folder instanceof Refusal ? room : folder.room
  }

  const inRoom =
    (action: Action): Reached =>
    (call, input) =>
      roomOf(call, input.conversation, action)
  const ofThing =
    (action: Action): Reached =>
    async (call, input) => {
      const found = await thingOf(call, input.thing, action)
      return found instanceof Refusal ? found : found.room
    }

  const seeing = (reached: Reached) => ({ right: reaching(reached).right })

  /** The words of a file that is a text; `null` for any other one. */
  async function wordsOf(thing: Thing): Promise<string | null | Refusal> {
    if (thing.fileId === null || !READABLE.test(thing.mediaType ?? '')) return null
    if ((thing.size ?? 0) > READ_FILE_MAX) return null
    const file = await files.find(thing.fileId)
    if (!file.ok) return unavailable()
    if (file.value === null) return new Refusal('UnknownFile')
    const opened = await files.open(file.value)
    if (!opened.ok) return unavailable()
    return opened.value === null ? new Refusal('UnknownFile') : new Response(opened.value).text()
  }

  /**
   * Everyone who wrote in the thing. What an earlier Wica kept says it by its versions, without who
   * asked the Wicamarades that wrote some of them; and a file is the words of the person who put it
   * there.
   */
  async function writersOf(thing: Thing): Promise<readonly string[] | Refusal> {
    if (thing.askedBy !== null) return thing.askedBy
    if (thing.kind === 'folder') return []
    const versions = thing.kind === 'text' ? await shelf.versions(thing.id) : null
    if (versions?.ok === false) return unavailable()
    return union(
      [thing.by, ...(versions?.value ?? []).map(({ by }) => by)]
        .map(writerOf)
        .flatMap(({ kind, id }) => (kind === 'person' ? [id] : [])),
    )
  }
  /** `value`, which shows words of the thing, with who wrote them for an agent that reads it. */
  async function told<T extends object>(
    call: ServiceCall,
    thing: Thing,
    value: T,
  ): Promise<T | Refusal> {
    if (!isAgent(call)) return value
    const writers = await writersOf(thing)
    return writers instanceof Refusal ? writers : writtenBy(value, writers)
  }
  /**
   * The things as a list shows them: by their names, and texts with how they begin, which an agent
   * reads only of those its person alone wrote (ADR 0082). `writtenBy` names the others.
   */
  async function allListed(call: ServiceCall, room: Conversation, things: readonly Thing[]) {
    if (!isAgent(call)) return things.map((thing) => listed(call, room, thing))
    const all = []
    for (const thing of things) {
      const writers = await writersOf(thing)
      if (writers instanceof Refusal) return writers
      const others = writers.filter((id) => id !== call.person)
      const by = await Promise.all(
        others.map(async (id) => (id === UNKNOWN_ASKER ? null : await options.nameOf(id))),
      )
      const shown = {
        ...listed(call, room, thing),
        ...(others.length === 0
          ? {}
          : { writtenBy: by.map((name) => nameOnly(name ?? '') || 'someone else') }),
      }
      all.push(inList(writtenBy(shown, writers, ['begins'])))
    }
    return all
  }

  const talk = 'conversation.talk'
  const see = 'conversation.see'

  return [
    {
      name: 'list_shelf',
      direct: true,
      kind: 'read',
      ...seeing(inRoom(see)),
      description:
        'List what is on the shelf of this conversation: the texts, pages, files and folders kept beside it, which the person sees, opens and corrects themself. Call it when they speak of something kept here, and when they speak of a text without naming it, such as "shorten the second paragraph": the one marked open is the one they have in front of them. How a text begins is left out when `writtenBy` names someone else: read_from_shelf gives it. Your own notes are not here: list_notes gives them.',
      input: object({
        conversation: CONVERSATION,
        search: text('Give only the things whose name or text holds these words.'),
        taken_off: flag('Give what was taken off the shelf instead, which can be put back.'),
      }),
      async run(call, input) {
        const room = await roomOf(call, input.conversation, see)
        if (room instanceof Refusal) return room
        const found = await shelf.of([room.id])
        if (!found.ok) return unavailable()
        let things = found.value.filter(
          ({ takenAt }) => (takenAt !== null) === (input.taken_off === true),
        )
        if (typeof input.search === 'string' && input.search.trim() !== '') {
          const words = plain(input.search).split(/\s+/u).filter(Boolean)
          const holding: Thing[] = []
          for (const thing of things) {
            const whole = thing.kind === 'text' ? await shelf.thing(thing.id) : null
            const said = plain(`${thing.name}\n${whole?.ok ? whole.value.body : ''}`)
            if (words.every((word) => said.includes(word))) holding.push(thing)
          }
          things = holding
        }
        const shown = await allListed(call, room, things)
        return shown instanceof Refusal ? shown : { things: shown }
      },
    },
    {
      name: 'read_from_shelf',
      direct: true,
      kind: 'read',
      ...seeing(ofThing(see)),
      description:
        'Read one thing on the shelf: a text whole in Markdown with its version, a page, the words of a text file, or what a folder holds. Read a text just before you change it, since the person may have corrected it. Give `since`, a version you read before, to also get what changed since then.',
      input: object(
        {
          thing: THING,
          since: number('A version of the text you read before.'),
          version: number('An earlier version to read instead of the text as it is now.'),
        },
        ['thing'],
      ),
      async run(call, input) {
        const found = await thingOf(call, input.thing, see)
        if (found instanceof Refusal) return found
        const { thing } = found
        const head = await told(
          call,
          thing,
          isAgent(call) ? listed(call, found.room, thing) : contentOf(thing),
        )
        if (head instanceof Refusal) return head
        if (thing.kind === 'text') {
          if (input.version !== undefined) {
            const old = await shelf.version(thing.id, Number(input.version))
            if (!old.ok) return refusalOf(old.failure)
            const { version, text: words, by, at } = old.value
            return { ...head, version, text: words, by: writerOf(by), at: at.toISOString() }
          }
          const body = thing.body ?? ''
          if (input.since === undefined) return { ...head, text: body }
          const before = await shelf.version(thing.id, Number(input.since))
          if (!before.ok && before.failure._tag !== 'UnknownVersion')
            return refusalOf(before.failure)
          return {
            ...head,
            text: body,
            // The version may have been passed over in the history, and the text is there anyway.
            changes: before.ok ? changesOf(before.value.text, body) : null,
          }
        }
        if (thing.kind === 'page')
          return isAgent(call) ? { ...head, html: thing.body ?? '', ...dataOf(thing) } : head
        if (thing.kind === 'folder') {
          const all = await shelf.of([thing.room])
          if (!all.ok) return unavailable()
          const holds = await allListed(
            call,
            found.room,
            all.value.filter((it) => it.folder === thing.id && it.takenAt === null),
          )
          return holds instanceof Refusal ? holds : { ...head, holds }
        }
        const words = await wordsOf(thing)
        if (words instanceof Refusal) return words
        return words === null
          ? { ...head, note: 'This file is not a text you can read here.' }
          : { ...head, text: words }
      },
    },
    {
      name: 'write_on_shelf',
      direct: true,
      kind: 'change',
      ...reaching(async (call, input) =>
        input.thing === undefined ? roomToWriteIn(call, input) : ofThing(talk)(call, input),
      ),
      description:
        'Put a new text on the shelf, in Markdown, when the person wants something they will read again, correct or use after this conversation, such as a letter, a list or a plan: write it here instead of in your answer, then tell them its name. Before you put one, list the shelf: when a text about the same thing is there, change that one. To write a whole text again, give `thing` and the version you read; to change a passage, use edit_on_shelf. What only you need goes in your notes, never here.',
      input: object(
        {
          name: text('What the person will look for it under, in a few words.'),
          text: text('The whole text, in Markdown. Do not begin it with its name.'),
          folder: text('The id of a folder of this shelf to put a new text in.'),
          thing: text('The id of a text already there, to write it whole again.'),
          version: number('With `thing`, the version you read and write from.'),
          was: text('With `thing`, in place of the version: the text you wrote from.'),
          action: text('Names this save, so that one sent twice counts once.'),
          conversation: CONVERSATION,
        },
        ['text'],
      ),
      async run(call, input) {
        if (typeof input.text !== 'string') return new Refusal('InvalidRequest')
        const by = writer(call)
        const action =
          typeof input.action === 'string' && input.action !== '' ? { action: input.action } : {}
        if (input.thing === undefined) {
          const room = await roomToWriteIn(call, input)
          if (room instanceof Refusal) return room
          if (isAgent(call) && idOf(input.name).trim() === '')
            return new Refusal('InvalidRequest', 'Give the text a name.')
          const made = await shelf.newText({
            room: room.id,
            name: idOf(input.name),
            by,
            askedBy: wordsIn(call),
            text: input.text,
            folder: typeof input.folder === 'string' ? input.folder : null,
            ...action,
          })
          return made.ok ? saved(call, room, made.value, false, false) : refusalOf(made.failure)
        }
        const found = await thingOf(call, input.thing, talk)
        if (found instanceof Refusal) return found
        const from: WrittenFrom | null =
          typeof input.was === 'string'
            ? { was: input.was }
            : typeof input.version === 'number'
              ? { version: input.version }
              : null
        if (from === null)
          return new Refusal(
            'InvalidRequest',
            'Read this text first, then give the version you read.',
          )
        const done = await shelf.save(found.thing.id, {
          by,
          askedBy: wordsIn(call),
          text: input.text,
          from,
          ...action,
        })
        if (!done.ok) return refusalOf(done.failure)
        const { thing, twice } = done.value
        return saved(call, found.room, thing, twice, thing.body !== input.text)
      },
    },
    {
      name: 'edit_on_shelf',
      direct: true,
      kind: 'change',
      ...reaching(ofThing(talk)),
      description:
        'Change one passage of a text on the shelf and leave the rest as it is, such as to shorten a paragraph or correct a line. Read the text first and copy the passage exactly. The person sees the change as you make it, so say in one sentence what you changed and do not repeat the text. When the person comments on a passage, their message holds its exact words between passage marks, then the comment: give the `thing` and the `place` of those marks with your change, so that it is made there even when the text says the same words elsewhere. Change a passage only when its comment asks for it, and answer a question with words.',
      input: object(
        {
          thing: THING,
          old: text('The exact passage to replace, with enough around it to be there only once.'),
          new: text('What takes its place; empty to remove it.'),
          every: flag('Replace it everywhere it is in the text.'),
          place: text(
            'The place of the passage the person commented on, as their message gives it.',
          ),
        },
        ['thing', 'old', 'new'],
      ),
      async run(call, input) {
        if (typeof input.old !== 'string' || typeof input.new !== 'string')
          return new Refusal('InvalidRequest')
        const place = typeof input.place === 'string' ? readPlace(input.place) : null
        const found = await thingOf(call, input.thing, talk)
        if (found instanceof Refusal) return found
        const done = await shelf.edit(found.thing.id, {
          by: writer(call),
          askedBy: wordsIn(call),
          old: input.old,
          new: input.new,
          every: input.every === true,
          ...(place === null ? {} : { place }),
        })
        return done.ok
          ? saved(call, found.room, done.value.thing, false, false)
          : refusalOf(done.failure)
      },
    },
    {
      name: 'list_text_versions',
      kind: 'read',
      ...seeing(ofThing(see)),
      description:
        'List the versions of a text on the shelf, the latest first, with who wrote each one and when. read_from_shelf reads one of them.',
      input: object({ thing: THING }, ['thing']),
      async run(call, input) {
        const found = await thingOf(call, input.thing, see)
        if (found instanceof Refusal) return found
        const versions = await shelf.versions(found.thing.id)
        if (!versions.ok) return unavailable()
        return {
          versions: versions.value.map(({ version, by, at }) => ({
            version,
            by: isAgent(call) ? saidBy(call, writerOf(by)) : writerOf(by),
            at: at.toISOString(),
          })),
        }
      },
    },
    {
      name: 'bring_back_text',
      kind: 'change',
      ...reaching(ofThing(talk)),
      description:
        'Make an earlier version of a text on the shelf the text again. The version it replaces stays in the list, so this can be undone the same way.',
      input: object({ thing: THING, version: number('The version to bring back.') }, [
        'thing',
        'version',
      ]),
      async run(call, input) {
        const found = await thingOf(call, input.thing, talk)
        if (found instanceof Refusal) return found
        const done = await shelf.bringBack(
          found.thing.id,
          Number(input.version),
          writer(call),
          wordsIn(call),
        )
        return done.ok
          ? saved(call, found.room, done.value.thing, false, false)
          : refusalOf(done.failure)
      },
    },
    {
      name: 'make_shelf_folder',
      kind: 'change',
      ...reaching(inRoom(talk)),
      description:
        'Make a folder on the shelf, and put in it the things you name. Do it when the person asks, or offer it when many things are about one subject.',
      input: object(
        {
          name: text('The words on its label.'),
          things: list(text('The id of a thing.'), 'What goes in it.'),
          conversation: CONVERSATION,
        },
        ['name'],
      ),
      async run(call, input) {
        if (input.things !== undefined && !isStrings(input.things))
          return new Refusal('InvalidRequest')
        const room = await roomOf(call, input.conversation, talk)
        if (room instanceof Refusal) return room
        const made = await shelf.newFolder({
          room: room.id,
          name: idOf(input.name),
          by: writer(call),
        })
        if (!made.ok) return refusalOf(made.failure)
        if (input.things !== undefined && input.things.length > 0) {
          const moved = await shelf.move(room.id, input.things, made.value.id)
          if (!moved.ok) {
            // Without what it was made for, an empty folder would be left behind.
            await shelf.erase(made.value.id)
            return refusalOf(moved.failure)
          }
        }
        return listed(call, room, made.value)
      },
    },
    {
      name: 'move_on_shelf',
      kind: 'change',
      ...reaching(inRoom(talk)),
      description:
        'Put things of the shelf in one of its folders, or take them out of their folder when no folder is named.',
      input: object(
        {
          things: list(text('The id of a thing.'), 'What to move.'),
          folder: text('The id of the folder; out of any folder when left out.'),
          conversation: CONVERSATION,
        },
        ['things'],
      ),
      async run(call, input) {
        if (!isStrings(input.things)) return new Refusal('InvalidRequest')
        const room = await roomOf(call, input.conversation, talk)
        if (room instanceof Refusal) return room
        const folder = typeof input.folder === 'string' ? input.folder : null
        return settled(shelf.move(room.id, input.things, folder))
      },
    },
    {
      name: 'rename_on_shelf',
      kind: 'change',
      ...reaching(ofThing(talk)),
      description: 'Give another name to a thing on the shelf.',
      input: object({ thing: THING, name: text('Its new name.') }, ['thing', 'name']),
      async run(call, input) {
        const found = await thingOf(call, input.thing, talk)
        if (found instanceof Refusal) return found
        if (idOf(input.name).trim() === '') return new Refusal('InvalidRequest', 'Give it a name.')
        return settled(shelf.rename(found.thing.id, idOf(input.name), wordsIn(call)))
      },
    },
    {
      name: 'keep_page_on_shelf',
      kind: 'change',
      // A page shown in a seat is kept on the shelf of its channel.
      ...reaching(inRoom(talk)),
      description:
        'Keep on the shelf a page you showed with show_page, so that the person finds it again and can go on using it. Do it when they ask to keep it, or when it is something they will come back to.',
      input: object(
        {
          call: text('The id of the show_page call.'),
          name: text('Its name; the title of the page when left out.'),
          conversation: CONVERSATION,
        },
        ['call'],
      ),
      async run(call, input) {
        const shownIn = await options.conversationOf(call, input.conversation ?? placeOf(call), see)
        if (shownIn instanceof Refusal) return shownIn
        const room = await roomOf(call, shownIn.id, talk)
        if (room instanceof Refusal) return room
        const callId = idOf(input.call)
        // The latest journal first: a page shown again after a rewrite is the one in sight.
        for (const journal of journalsOf(shownIn).toReversed()) {
          const items = await options.itemsOf(journal)
          if (items === null) return unavailable()
          const page = pageIn(items, callId)
          if (page === null) continue
          const kept = await shelf.keepPage({
            room: room.id,
            // Who made the page changes it later, whoever keeps it.
            by: `agent:${shownIn.place?.kind === 'seat' ? shownIn.place.agent : shownIn.id}`,
            name: idOf(input.name) || titleOf(page.html) || 'Page',
            call: callId,
            askedBy: options.askedForPage(items, shownIn.owner, callId) ?? [UNKNOWN_ASKER],
            ...page,
          })
          return kept.ok ? listed(call, room, kept.value) : refusalOf(kept.failure)
        }
        return new Refusal(
          'InvalidRequest',
          'No page you wrote was shown by that call. A page a service brought cannot be kept.',
        )
      },
    },
    {
      name: 'change_kept_page',
      kind: 'change',
      ...reaching(ofThing(talk)),
      description:
        'Give new data to a page kept on the shelf, or replace the page itself. The person sees it change where it is open.',
      input: object(
        {
          thing: THING,
          data: { type: 'object', description: 'The new data, which the page receives.' },
          html: text('The whole new page, when the page itself has to change.'),
        },
        ['thing'],
      ),
      async run(call, input) {
        const { data, html } = input
        if ((data === undefined && html === undefined) || (data !== undefined && !isRecord(data)))
          return new Refusal('InvalidRequest', 'Give the new data as an object, or the new page.')
        if (html !== undefined && (typeof html !== 'string' || html === ''))
          return new Refusal('InvalidRequest')
        if (html !== undefined && html.length > options.pageMax)
          return new Refusal(
            'InvalidRequest',
            `A page holds at most ${options.pageMax} characters.`,
          )
        const found = await thingOf(call, input.thing, talk)
        if (found instanceof Refusal) return found
        // The page answers to the Wicamarade that made it, which another one's change leaves so.
        const changed = await shelf.changePage(found.thing.id, found.thing.by, {
          ...(html === undefined ? {} : { html }),
          ...(data === undefined ? {} : { data }),
          askedBy: wordsIn(call),
        })
        return changed.ok ? listed(call, found.room, changed.value) : refusalOf(changed.failure)
      },
    },
    {
      name: 'keep_file_on_shelf',
      kind: 'change',
      ...reaching(inRoom(talk)),
      description:
        'Keep on the shelf the files one of your calls returned, such as an image or a table, or a file the person added to a message, so that the person finds them again.',
      input: object({
        call: text('The id of the call that returned them.'),
        file: text('The id of one file, such as the one written before a file of a message.'),
        name: text('Its name on the shelf; the name of the file when left out.'),
        conversation: CONVERSATION,
      }),
      async run(call, input) {
        const from = await options.conversationOf(call, input.conversation ?? placeOf(call), see)
        if (from instanceof Refusal) return from
        const room = await roomOf(call, from.id, talk)
        if (room instanceof Refusal) return room
        const callId = idOf(input.call)
        const named = new Set<string>(typeof input.file === 'string' ? [input.file] : [])
        /** Whose words what brought each file holds. */
        const brought = new Map<string, readonly string[]>()
        for (const journal of journalsOf(from)) {
          const items = await options.itemsOf(journal)
          if (items === null) return unavailable()
          const wrote = options.writersIn(items, from.owner)
          for (const item of items) {
            const isOfCall =
              typeof input.file !== 'string' && 'callId' in item && item.callId === callId
            for (const id of options.filesIn([item])) {
              if (isOfCall) named.add(id)
              if (named.has(id))
                brought.set(id, union(brought.get(id) ?? [], wrote.get(item.id) ?? []))
            }
          }
        }
        const kept = []
        const own: StoredFile[] = []
        for (const id of named) {
          const file = await files.find(id)
          if (!file.ok) return unavailable()
          // A file of another conversation is unknown here, whatever its id.
          const of = file.value?.conversationId
          if (file.value !== null && (of === from.id || of === room.id)) own.push(file.value)
        }
        if (own.length === 0)
          return new Refusal('UnknownFile', 'No file of this conversation is there.')
        for (const file of own) {
          const done = await shelf.keepFile(
            room.id,
            file,
            writer(call),
            room.owner,
            own.length === 1 && typeof input.name === 'string' ? input.name : undefined,
            picturesOf(room.look).has(file.id),
            union(brought.get(file.id) ?? [], wordsIn(call)),
          )
          if (!done.ok)
            return refusalOf(
              done.failure,
              wordsIn(call).every((id) => id === room.owner),
            )
          kept.push(listed(call, room, done.value))
        }
        return { things: kept }
      },
    },
    {
      name: 'take_off_shelf',
      kind: 'change',
      ...reaching(ofThing(talk)),
      description:
        'Take a thing off the shelf, a folder with what it holds. It can be put back for 30 days. Do it only when the person asks.',
      input: object({ thing: THING }, ['thing']),
      async run(call, input) {
        const found = await thingOf(call, input.thing, talk)
        return found instanceof Refusal ? found : settled(shelf.takeOff(found.thing.id))
      },
    },
    {
      name: 'put_back_on_shelf',
      kind: 'change',
      ...reaching(ofThing(talk)),
      description:
        'Put back on the shelf something that was taken off, a folder with what it held. list_shelf with taken_off gives them.',
      input: object({ thing: THING }, ['thing']),
      async run(call, input) {
        const found = await thingOf(call, input.thing, talk)
        return found instanceof Refusal ? found : settled(shelf.putBack(found.thing.id))
      },
    },
    {
      name: 'erase_from_shelf',
      kind: 'erases',
      right: reaching(ofThing('conversation.erase')).right,
      description:
        'Erase a thing of the shelf for good, with its versions and its file; a folder with what it holds. Nothing brings it back.',
      input: object({ thing: THING }, ['thing']),
      async run(call, input) {
        const found = await thingOf(call, input.thing, 'conversation.erase')
        return found instanceof Refusal ? found : settled(shelf.erase(found.thing.id))
      },
    },
    {
      name: 'open_on_shelf',
      kind: 'answer',
      right: reaching(inRoom(talk)).right,
      description:
        'Say what the person has open of the shelf, so that their Wicamarade knows which text they speak of.',
      input: object({
        conversation: CONVERSATION,
        thing: text('What is open; nothing when left out.'),
      }),
      async run(call, input) {
        const room = await roomOf(call, input.conversation, talk)
        if (room instanceof Refusal) return room
        // What its owner has open is not changed by those it is shared with.
        if (room.owner !== call.person) return null
        const id = typeof input.thing === 'string' ? input.thing : null
        const opened = await shelf.open(room.id, id)
        return opened.ok ? null : unavailable()
      },
    },
    {
      name: 'send_from_kept_page',
      kind: 'answer',
      modelAnswers: true,
      right: reaching(ofThing(talk)).right,
      description:
        'Send the Wicamarade what a page kept on the shelf says, once for each time the person acted in the page.',
      input: object(
        {
          thing: THING,
          text: text('What the page says.'),
          id: text('The id of this message, the same when it is sent again.'),
        },
        ['thing', 'text', 'id'],
      ),
      async run(call, input) {
        const body = idOf(input.text)
        const key = idOf(input.id)
        if (body === '' || key === '') return new Refusal('InvalidRequest')
        if (body.length > options.messageMax)
          return new Refusal(
            'InvalidRequest',
            `A page says at most ${options.messageMax} characters.`,
          )
        const found = await thingOf(call, input.thing, talk)
        if (found instanceof Refusal) return found
        const { thing, room } = found
        if (thing.kind !== 'page') return new Refusal('InvalidRequest', 'This is not a page.')
        const maker = writerOf(thing.by).id
        if (room.place?.kind === 'channel' && !room.place.members.includes(maker))
          return new Refusal('NotAMember', 'The Wicamarade that made this page is no longer here.')
        const to = room.place?.kind === 'channel' ? seatId(room.id, maker) : room.id
        const sent = await options.message(
          to,
          { callId: (thing.source ?? '').replace(/^call:/u, ''), name: thing.name },
          body,
          key,
          wordsIn(call),
          // One kept before Wica wrote it down is as its call showed it, unless it changed since.
          thing.askedBy ??
            (thing.updatedAt.getTime() === thing.createdAt.getTime() ? undefined : [UNKNOWN_ASKER]),
        )
        return sent ? null : unavailable()
      },
    },
  ]
}
