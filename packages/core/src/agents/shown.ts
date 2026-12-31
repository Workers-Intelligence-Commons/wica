// A conversation as it leaves Wica to be read: its stored items without the secrets of its calls
// (ADR 0013, ADR 0060). What is stored stays whole, for the model and the tools. Every reader of a
// conversation's stream goes through here, so no browser, program or copy on a device receives a
// hidden value; the one exception is the call the person has to judge, which they ask for by
// itself (`waitingInput`).
//
// Wica hides what it knows to be secret and nothing else: the values of the secrets that the
// conversation's person may use, wherever a call shows them, and the fields a tool declares secret
// in its input. It guesses nothing from the text.

import {
  CALL_TOOL,
  LIST_FUNCTIONS_TOOL,
  type Item,
  type Part,
  readSearchResult,
  RUN_SCRIPT_TOOL,
  SEARCH_TOOL,
} from '@workers-intelligence-commons/harness'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import {
  type ConversationEntry,
  INDEX_CHECK_PREFIX,
  INDEX_TIMER_PREFIX,
  isCall,
  type IndexCheck,
  type IndexTimer,
  REWRITE_META,
} from '@workers-intelligence-commons/wica-client/api'
import {
  conversationStream,
  indexStream,
  type Json,
  journalOf,
} from '@workers-intelligence-commons/wica-client/protocol'
import { asPerson, type Authorization } from '../authz/port.ts'
import { ownerOf, type OrgStore, type Owner } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { declaredHidden, HIDDEN, Known, secretResource, type Secrets } from '../secrets/port.ts'
import type { SyncLog, SyncStorageFailure } from '../sync/port.ts'
import { type Agents, type Conversation, currentJournal } from './port.ts'

type Schema = Readonly<Record<string, unknown>>

/** What Wica knows to hide in the calls of one conversation. */
export type Sight = {
  readonly known: Known
  /** The input schema of a tool as the conversation was given it; `undefined` when it was not. */
  readonly schemaOf: (tool: string) => Schema | undefined
  /** The names of the fields those schemas declare secret, for what a script writes in them. */
  readonly secretFields: ReadonlySet<string>
}

/** A sight that hides nothing, for what shows no call. */
export const BLIND: Sight = {
  known: Known.NONE,
  schemaOf: () => undefined,
  secretFields: new Set(),
}

/** Why Wica cannot tell what to hide, so that it shows nothing rather than a secret. */
export type SightFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** The values of the secrets a person may use, which Wica hides in what their calls show. */
export type KnownTo = (personId: string) => Promise<Result<Known, SightFailure>>

/**
 * The secrets the person may use: their own, those of the organizations whose secrets they may use,
 * and the instance's, as the authorization decides. A secret of anyone else is never used to hide,
 * so the mark never tells a reader that a text of theirs is someone else's secret.
 */
export function knownTo(deps: {
  readonly secrets: Pick<Secrets, 'known'> | undefined
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly authorization: Pick<Authorization, 'may'>
}): KnownTo {
  return async (personId) => {
    const { secrets } = deps
    if (secrets === undefined) return ok(Known.NONE)
    const viewer = await deps.orgs.viewer(personId)
    if (!viewer.ok) return fail({ _tag: 'StorageUnavailable', cause: viewer.failure })
    // A person's own secrets are theirs to hide, whatever they may still do with them.
    const owners: Owner[] = [ownerOf('person', personId)]
    const shared = [
      ...[...viewer.value.organizations.keys()].map((id) => ownerOf('organization', id)),
      ownerOf('instance', null),
    ]
    for (const owner of shared) {
      const may = await deps.authorization.may(
        asPerson(personId),
        'secret.use',
        secretResource({ owner, name: '' }),
      )
      if (!may.ok) return fail({ _tag: 'StorageUnavailable', cause: may.failure })
      if (may.value) owners.push(owner)
    }
    const known = await secrets.known(owners)
    return known.ok ? known : fail({ _tag: 'StorageUnavailable', cause: known.failure })
  }
}

/**
 * The input schemas the conversation was given its tools with: the fixed list it opened with, and
 * what each search for a tool found in the open mode, and what the list of the functions told in the
 * script mode.
 */
export function schemasIn(items: readonly Item[]): ReadonlyMap<string, Schema> {
  const schemas = new Map<string, Schema>()
  const searches = new Set<string>()
  const lists = new Set<string>()
  for (const item of items) {
    if (item.kind === 'opened')
      for (const tool of item.tools) schemas.set(tool.name, tool.inputSchema as Schema)
    else if (item.kind === 'tool_call' && item.tool === SEARCH_TOOL.name) searches.add(item.callId)
    else if (item.kind === 'tool_call' && item.tool === LIST_FUNCTIONS_TOOL.name)
      lists.add(item.callId)
    else if (item.kind === 'tool_result' && lists.has(item.callId)) {
      for (const part of item.output)
        if (part.type === 'text')
          for (const [name, schema] of listedFunctions(part.text)) schemas.set(name, schema)
    } else if (
      (item.kind === 'tool_result' || item.kind === 'tool_outcome') &&
      searches.has(item.callId)
    )
      for (const part of item.output)
        if (part.type === 'text')
          for (const tool of readSearchResult(part.text))
            schemas.set(tool.name, tool.inputSchema as Schema)
  }
  return schemas
}

/** The functions a list describes in full, each with the schema of its input. */
function listedFunctions(text: string): [string, Schema][] {
  const found: [string, Schema][] = []
  let name: string | undefined
  let starts = true
  for (const line of text.split('\n')) {
    // A description may hold any line, so a name is only read where a function begins.
    if (starts) name = /^([^\s:]+): /u.exec(line)?.[1]
    starts = false
    if (!line.startsWith('Input: ')) continue
    try {
      const schema: unknown = JSON.parse(line.slice('Input: '.length))
      if (name !== undefined && isRecord(schema)) found.push([name, schema])
      // The next function comes after an empty line.
      starts = true
    } catch {
      // A line of the description.
    }
  }
  return found
}

/** The names of the fields `schema` declares secret, at any depth. */
function secretFieldsOf(schema: unknown): string[] {
  if (!isRecord(schema)) return []
  const properties = isRecord(schema.properties) ? Object.entries(schema.properties) : []
  return [
    ...properties.flatMap(([name, at]) => [
      ...(isRecord(at) && at.writeOnly === true ? [name] : []),
      ...secretFieldsOf(at),
    ]),
    ...secretFieldsOf(schema.items),
  ]
}

/** A text as JavaScript writes it, between any of its three marks. */
const WRITTEN =
  String.raw`"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|` + '`(?:[^`\\\\]|\\\\[\\s\\S])*`'

/** The script without the texts it writes itself in a field that a tool declares secret. */
function shownScript(script: string, fields: ReadonlySet<string>): string {
  let shown = script
  for (const field of fields) {
    const name = field.replaceAll(/[\\^$.*+?()[\]{}|/]/gu, String.raw`\$&`)
    const written = new RegExp(
      String.raw`(?<![\p{L}\p{N}_$])(["']?${name}["']?\s*[:=]\s*)(?:${WRITTEN})`,
      'gu',
    )
    shown = shown.replaceAll(written, (_, before: string) => `${before}${JSON.stringify(HIDDEN)}`)
  }
  return shown
}

/** The sight over `items`, the conversation's whole journal, with what its person's secrets are. */
export const sightOver = (known: Known, items: readonly Item[]): Sight => {
  const schemas = schemasIn(items)
  return {
    known,
    schemaOf: (tool) => schemas.get(tool),
    secretFields: new Set([...schemas.values()].flatMap(secretFieldsOf)),
  }
}

/** What a call sends, without what its tool declares secret nor any known value. */
export function shownInput<A>(tool: string, input: A, sight: Sight): A {
  if (tool === RUN_SCRIPT_TOOL.name && isRecord(input) && typeof input.script === 'string')
    return sight.known.value({
      ...input,
      script: shownScript(input.script, sight.secretFields),
    }) as A
  const declared =
    tool === CALL_TOOL.name && isRecord(input) && typeof input.name === 'string'
      ? { ...input, input: declaredHidden(input.input, sight.schemaOf(input.name)) }
      : declaredHidden(input, sight.schemaOf(tool))
  return sight.known.value(declared) as A
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const shownParts = (parts: readonly Part[], known: Known): Part[] =>
  parts.map((part) =>
    part.type === 'text'
      ? { ...part, text: known.text(part.text) }
      : part.type === 'file'
        ? shownFile(part, known)
        : part,
  )

/** A file given in its address, such as one a Connector returns: its media type, then its bytes. */
const DATA = /^data:([^,]*);base64,(.*)$/su

/**
 * A file a call received, without the known values its bytes hold, whatever its media type says.
 * Its SHA-256 stays that of the file as the tool returned it.
 */
function shownFile(part: Extract<Part, { type: 'file' }>, known: Known): Part {
  const found = DATA.exec(part.uri)
  if (found === null) return { ...part, uri: known.text(part.uri) }
  const [, type = '', data = ''] = found
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  } catch {
    return part
  }
  const shown = known.bytes(bytes)
  if (shown === bytes) return part
  let binary = ''
  for (const byte of shown) binary += String.fromCharCode(byte)
  return { ...part, uri: `data:${type};base64,${btoa(binary)}` }
}

/** The item without the secrets of what a call sent or received. */
export function shownItem(item: Item, sight: Sight): Item {
  const { known } = sight
  switch (item.kind) {
    case 'tool_call':
    case 'function_call':
      // A question to the person is written for them, and its options are sent back as they are.
      return item.tool === ASK_USER_TOOL
        ? item
        : { ...item, input: shownInput(item.tool, item.input, sight) }
    case 'tool_result':
    case 'tool_outcome':
      // What a page is shown with comes from the call too (ADR 0059).
      return {
        ...item,
        output: shownParts(item.output, known),
        ...(item.display === undefined ? {} : { display: known.value(item.display) }),
      }
    case 'tool_question':
      return item.state === undefined ? item : { ...item, state: known.value(item.state) }
    case 'tool_answer':
      return { ...item, answer: known.value(item.answer) }
    case 'context':
      // The note of the calls that ran before a rewrite repeats what they sent and received.
      return item.meta?.[REWRITE_META] === 'ran'
        ? { ...item, parts: shownParts(item.parts, known) }
        : item
    default:
      return item
  }
}

/** Whether `item` shows something of a call, which `shownItem` then reads. */
function showsCall(item: Item): boolean {
  switch (item.kind) {
    case 'tool_call':
    case 'function_call':
      return item.tool !== ASK_USER_TOOL
    case 'tool_result':
    case 'tool_outcome':
    case 'tool_answer':
      return true
    case 'tool_question':
      return item.state !== undefined
    case 'context':
      return item.meta?.[REWRITE_META] === 'ran'
    default:
      return false
  }
}

const CONVERSATION = conversationStream('')
const INDEX = indexStream('')

/** Whether the entry `key` of an index is a timer or a check, whose note may repeat what a call received. */
const isPlanned = (key: string) =>
  key.startsWith(INDEX_TIMER_PREFIX) || key.startsWith(INDEX_CHECK_PREFIX)

const itemOf = (value: Json): Item => (value as unknown as ConversationEntry).item
const withItem = (value: Json, item: Item): Json =>
  ({ ...(value as unknown as ConversationEntry), item }) as unknown as Json

/** The items of the journal `stream` holds, in their order. */
async function itemsIn(
  log: Pick<SyncLog, 'snapshot'>,
  stream: string,
): Promise<Result<readonly Item[], SyncStorageFailure>> {
  const all = await log.snapshot(stream)
  return all.ok
    ? ok(
        all.value.entries
          .map(({ value }) => value as unknown as ConversationEntry)
          .toSorted((a, b) => a.seq - b.seq)
          .map(({ item }) => item),
      )
    : all
}

/**
 * What to hide in the calls of a conversation, whose person and journal it is given: the secrets
 * that person may use, and the schemas its journal holds.
 */
export function sightOf(deps: {
  readonly log: Pick<SyncLog, 'snapshot'>
  readonly knownTo: KnownTo
}) {
  return async (
    conversation: Pick<Conversation, 'owner' | 'id' | 'branch'>,
    items?: readonly Item[],
  ): Promise<Result<Sight, SightFailure>> => {
    const known = await deps.knownTo(conversation.owner)
    if (!known.ok) return known
    const read = items
      ? ok(items)
      : await itemsIn(deps.log, conversationStream(currentJournal(conversation)))
    return read.ok ? ok(sightOver(known.value, read.value)) : read
  }
}

/**
 * What readers outside Wica may read of `log`. The streams of conversations lose what Wica hides
 * in their calls, and a person's index what it hides in the notes of their timers and checks. A conversation
 * whose secrets Wica cannot read fails rather than show them; an index then hides these notes whole,
 * because everything else the person has is found through it.
 */
export function shownLog(
  log: SyncLog,
  deps: { readonly find: Agents['find']; readonly knownTo: KnownTo },
): Pick<SyncLog, 'read' | 'snapshot'> {
  const sight = sightOf({ log, knownTo: deps.knownTo })
  /** What to hide in the calls of the conversation of `stream`; nothing once it is gone. */
  async function sightIn(
    stream: string,
    items?: readonly Item[],
  ): Promise<Result<Sight, SyncStorageFailure>> {
    const journal = stream.slice(CONVERSATION.length)
    const found = await deps.find(journalOf(journal).conversationId)
    if (!found.ok) return fail({ _tag: 'StorageUnavailable', cause: found.failure })
    // A conversation gone, as in the trash's last step, has no person whose secrets to know.
    if (found.value === null) return ok(BLIND)
    // The stream read may be a journal before a rewrite: its own items tell its tools.
    const read = items ? ok(items) : await itemsIn(log, stream)
    return read.ok ? sight(found.value, read.value) : read
  }
  /** Shows the timers and the checks of the index `stream` without the secrets of its person in their notes. */
  async function plannedIn(stream: string): Promise<(value: Json) => Json> {
    const known = await deps.knownTo(stream.slice(INDEX.length))
    return (value) => {
      const planned = value as unknown as IndexTimer | IndexCheck
      return { ...planned, note: known.ok ? known.value.text(planned.note) : HIDDEN }
    }
  }
  return {
    async read(stream, after, limit) {
      const found = await log.read(stream, after, limit)
      if (found.ok && found.value.kind === 'changes' && stream.startsWith(INDEX)) {
        const { changes } = found.value
        if (!changes.some(({ op, key }) => op === 'put' && isPlanned(key))) return found
        const shown = await plannedIn(stream)
        return ok({
          ...found.value,
          changes: changes.map((change) =>
            change.op === 'put' && isPlanned(change.key)
              ? { ...change, value: shown(change.value) }
              : change,
          ),
        })
      }
      if (!found.ok || found.value.kind === 'reload' || !stream.startsWith(CONVERSATION))
        return found
      const shows = found.value.changes.flatMap((change) =>
        change.op === 'put' && showsCall(itemOf(change.value)) ? [itemOf(change.value)] : [],
      )
      if (shows.length === 0) return found
      // Only what a call sends needs its tool's schema, which may be anywhere earlier.
      const sent = shows.some(isCall)
      const seen = await sightIn(stream, sent ? undefined : [])
      if (!seen.ok) return seen
      const changes = found.value.changes.map((change) =>
        change.op === 'put'
          ? {
              ...change,
              value: withItem(change.value, shownItem(itemOf(change.value), seen.value)),
            }
          : change,
      )
      return ok({ ...found.value, changes })
    },
    async snapshot(stream) {
      const found = await log.snapshot(stream)
      if (found.ok && stream.startsWith(INDEX)) {
        const { entries } = found.value
        if (!entries.some(({ key }) => isPlanned(key))) return found
        const shown = await plannedIn(stream)
        return ok({
          ...found.value,
          entries: entries.map((entry) =>
            isPlanned(entry.key) ? { ...entry, value: shown(entry.value) } : entry,
          ),
        })
      }
      if (!found.ok || !stream.startsWith(CONVERSATION)) return found
      const items = found.value.entries
        .map(({ value }) => value as unknown as ConversationEntry)
        .toSorted((a, b) => a.seq - b.seq)
        .map(({ item }) => item)
      if (!items.some(showsCall)) return found
      const seen = await sightIn(stream, items)
      if (!seen.ok) return seen
      const entries = found.value.entries.map((entry) => ({
        ...entry,
        value: withItem(entry.value, shownItem(itemOf(entry.value), seen.value)),
      }))
      return ok({ ...found.value, entries })
    },
  }
}
