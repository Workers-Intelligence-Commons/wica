// The files of conversations in the public API (ADR 0072): the bytes pass as a stream, which is no
// call of a tool, so these routes reach no service. Each one asks the authorization about the
// file's conversation, and a file nobody may see looks unknown.

import type { FileView } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { Conversation } from '../agents/port.ts'
import { type Authenticator, isInterface, type Principal } from '../auth/port.ts'
import { type Action, authenticated, type AuthorizedEnv, refuse } from '../authz/port.ts'
import { picturesOf } from '../look/port.ts'
import type { Result } from '../result.ts'
import type { Known } from '../secrets/port.ts'
import { Refusal } from '../services/port.ts'
import type { Shelf } from '../shelf/port.ts'
import { filesFull, type Bytes, type Files, type StoredFile } from './port.ts'
import { shownBytes } from './shown.ts'

export type FileRoutesOptions = {
  readonly authenticator: Authenticator
  readonly files: Files
  /** The files the shelf of a conversation names (ADR 0073). */
  readonly onShelf: Shelf['filesOf']
  /** The conversation once the principal may do `action` on it, or why not. */
  readonly reach: (
    principal: Principal,
    conversationId: string,
    action: Action,
  ) => Promise<Conversation | Refusal>
  /** The secrets a person may use, which a file that a call returned never shows (ADR 0060). */
  readonly knownTo: (personId: string) => Promise<Result<Known, { readonly _tag: string }>>
}

const viewOf = (file: StoredFile): FileView => ({
  id: file.id,
  conversationId: file.conversationId ?? '',
  origin: file.origin,
  name: file.name,
  mediaType: file.mediaType,
  size: file.size,
  createdAt: file.createdAt.toISOString(),
})

/** The types a browser shows without running anything they hold. Any other one passes as bytes. */
const INERT =
  /^(?:image\/(?:png|jpeg|gif|webp|avif|bmp)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/u

const typeOf = (sent: string | undefined) => {
  const type = sent?.split(';')[0]?.trim().toLowerCase() ?? ''
  return /^[\w.+-]+\/[\w.+-]+$/u.test(type) ? type : 'application/octet-stream'
}

/** The name in a header: its plain characters, then all of it escaped. */
const attachment = (name: string) => {
  const plain = name.replaceAll(/[^\w .()-]/gu, '_')
  const escaped = encodeURIComponent(name).replaceAll(
    /['()*]/gu,
    (it) => `%${it.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${plain}"; filename*=UTF-8''${escaped}`
}

const refused = (c: Context, { error, reason }: Refusal) => refuse(c, error, reason)

export function fileRoutes(options: FileRoutesOptions): Hono<AuthorizedEnv> {
  const { files, reach, knownTo } = options
  const app = new Hono<AuthorizedEnv>()
  const person = authenticated(options.authenticator)

  /** The file the path names once the caller may do `action` on its conversation. */
  const named = async (c: Context<AuthorizedEnv>, action: Action) => {
    const found = await files.find(c.req.param('file') ?? '')
    if (!found.ok) return new Refusal('StorageUnavailable')
    if (found.value === null) return new Refusal('UnknownFile')
    const { conversationId } = found.value
    if (conversationId === null) return new Refusal('UnknownFile')
    const conversation = await reach(c.var.principal, conversationId, action)
    if (!(conversation instanceof Refusal)) return { file: found.value, conversation }
    return conversation.error === 'UnknownConversation' ? new Refusal('UnknownFile') : conversation
  }

  app.get('/conversations/:conversation/files', person, async (c) => {
    const conversation = await reach(
      c.var.principal,
      c.req.param('conversation'),
      'conversation.see',
    )
    if (conversation instanceof Refusal) return refused(c, conversation)
    const found = await files.of([conversation.id])
    return found.ok ? c.json({ files: found.value.map(viewOf) }) : refuse(c, 'StorageUnavailable')
  })

  app.post('/conversations/:conversation/files', person, async (c) => {
    const { principal } = c.var
    const conversation = await reach(principal, c.req.param('conversation'), 'conversation.talk')
    if (conversation instanceof Refusal) return refused(c, conversation)
    // A program acts through the services, whose rules its person set (ADR 0056).
    if (!isInterface(principal)) return refuse(c, 'Forbidden')
    if (conversation.deletedAt !== null) return refuse(c, 'InTrash')
    const length = c.req.header('content-length')
    if (length === undefined || !/^\d+$/u.test(length))
      return refuse(c, 'InvalidRequest', 'Send the size of the file in Content-Length.')
    const upload = c.req.query('upload') ?? ''
    const added = await files.add(
      {
        person: conversation.owner,
        conversationId: conversation.id,
        origin: 'person',
        name: c.req.query('name') ?? '',
        mediaType: typeOf(c.req.header('content-type')),
        size: Number(length),
      },
      (c.req.raw.body ?? new Blob([]).stream()) as Bytes,
      upload === '' ? undefined : { by: principal.personId, id: upload },
    )
    if (added.ok) return c.json(viewOf(added.value), 201)
    const { failure } = added
    if (failure._tag === 'TooLarge')
      return refuse(
        c,
        'FileTooLarge',
        `This Wica keeps files of ${failure.maxBytes / 1_000_000} MB at most.`,
      )
    if (failure._tag === 'FilesFull')
      return refused(c, filesFull(failure, principal.personId === conversation.owner))
    if (failure._tag === 'FilesApart')
      return refuse(
        c,
        'FilesApart',
        'This server of Wica does not reach the folder where the files are kept, so it would lose this one. Nothing was sent. Tell who runs this Wica.',
      )
    return failure._tag === 'WrongSize'
      ? refuse(c, 'InvalidRequest', 'The file did not arrive whole.')
      : refuse(c, 'StorageUnavailable')
  })

  app.get('/files/:file', person, async (c) => {
    const found = await named(c, 'conversation.see')
    if (found instanceof Refusal) return refused(c, found)
    const { file, conversation } = found
    // Without what to hide, the file would show it.
    const known = await knownTo(conversation.owner)
    if (!known.ok) return refuse(c, 'StorageUnavailable')
    const opened = await files.open(file)
    if (!opened.ok) return refuse(c, 'StorageUnavailable')
    if (opened.value === null) return refuse(c, 'UnknownFile')
    const { body, whole } = shownBytes(file, opened.value, known.value)
    const type = typeOf(file.mediaType)
    // A HEAD request takes this route too, and nobody would read or close its body.
    const asked = c.req.raw.method !== 'HEAD'
    if (!asked) await body.cancel()
    return new Response(asked ? body : null, {
      headers: {
        'content-type': INERT.test(type) ? type : 'application/octet-stream',
        'content-disposition': attachment(file.name),
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox",
        'cross-origin-resource-policy': 'same-site',
        'cache-control': 'private, no-store',
        ...(whole ? { 'content-length': String(file.size) } : {}),
      },
    })
  })

  app.delete('/files/:file', person, async (c) => {
    const found = await named(c, 'conversation.erase')
    if (found instanceof Refusal) return refused(c, found)
    if (!isInterface(c.var.principal)) return refuse(c, 'Forbidden')
    if (picturesOf(found.conversation.look).has(found.file.id))
      return refuse(c, 'Forbidden', 'This picture is for the wall of the room: take it down there.')
    if (found.file.origin === 'call')
      return refuse(c, 'Forbidden', 'A tool returned this file, which goes with its conversation.')
    const shelf = await options.onShelf(found.conversation.id)
    if (!shelf.ok) return refuse(c, 'StorageUnavailable')
    if (shelf.value.has(found.file.id))
      return refuse(c, 'Forbidden', 'This file is on the shelf: erase it from there.')
    const removed = await files.remove(found.file)
    return removed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  return app
}
