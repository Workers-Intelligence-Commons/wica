// The public API's agents, conversations and settings (ADR 0008), mounted under `/api`: each route
// reaches the service that does what it asks (ADR 0056) and adds no rule. The streams are how a
// reader follows what changes, so they have no service: the rights of the sync module decide them.

import { interfacePages, type StreamRead } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import { accessTopic, type Principal } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv, ownerIdOf, refuse } from '../authz/port.ts'
import { type Input, Refusal } from '../services/port.ts'
import type { ApiOptions, StreamConnection } from './port.ts'

/** Changes one HTTP read returns at most; a reader asks again from the last one. */
const PAGE = 500

/**
 * Bytes a platform's socket holds unsent: Bun counts them with a method, Node's `ws` and browsers
 * with a property; Cloudflare tells nothing, and sends as it goes.
 */
function buffered(raw: unknown): number {
  const socket = raw as { getBufferedAmount?: () => number; bufferedAmount?: number } | undefined
  return socket?.getBufferedAmount?.() ?? socket?.bufferedAmount ?? 0
}

/** The numbers of a query, which an address gives as text. */
const pageOf = ({ after, limit, ...rest }: Input): Input => ({
  ...rest,
  ...(after === undefined ? {} : { after: Number(after) }),
  ...(limit === undefined ? {} : { limit: Number(limit) }),
})
/** A search in the messages, whose limit an address gives as text. */
const searchOf = ({ limit, ...rest }: Input): Input => ({
  ...rest,
  ...(limit === undefined ? {} : { limit: Number(limit) }),
})
/** The lines a reader of a note asks for, which an address gives as text. */
const lines = ({ from, to, ...rest }: Input): Input => ({
  ...rest,
  ...(from === undefined ? {} : { from: Number(from) }),
  ...(to === undefined ? {} : { to: Number(to) }),
})
/** A search of the notes, whose case an address gives as text. */
const noteSearch = ({ ignore_case, ...rest }: Input): Input => ({
  ...rest,
  ...(ignore_case === undefined ? {} : { ignore_case: ignore_case === 'true' }),
})
/** A search of a shelf, and the versions of its texts, which an address gives as text. */
const shelfSearch = ({ taken_off, ...rest }: Input): Input => ({
  ...rest,
  ...(taken_off === undefined ? {} : { taken_off: taken_off === 'true' }),
})
const versionsOf = ({ since, version, ...rest }: Input): Input => ({
  ...rest,
  ...(since === undefined ? {} : { since: Number(since) }),
  ...(version === undefined ? {} : { version: Number(version) }),
})
/** The thing an address names, whatever the body says of it. */
const thingShared = ({ kind, id, ...input }: Input): Input => ({ ...input, thing: { kind, id } })
/** The answers of one level, whatever the body says of it. */
const ofPerson = (input: Input): Input => ({ ...input, level: 'person' })
const ofAgent = ({ agent, ...input }: Input): Input => ({ ...input, level: 'agent', id: agent })
const ofProgram = ({ program, ...input }: Input): Input => ({
  ...input,
  level: 'program',
  id: program,
})

export function apiRoutes(options: ApiOptions): Hono<AuthorizedEnv> {
  const { authenticator, log, rights } = options
  const { has, serve, reach } = options.entry
  const notificationsPage = options.notificationsPage ?? interfacePages.notifications
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(authenticator))

  app.get('/agents', serve('list_agents'))
  app.post('/agents', serve('create_agent', 201))
  app.get('/agents/:agent', serve('read_agent'))
  app.patch('/agents/:agent', serve('change_agent'))
  app.put('/agents/:agent/grants', serve('set_agent_grants'))
  app.put('/agents/:agent/grants/:kind/:resource', serve('give_to_agent'))
  app.delete('/agents/:agent/grants/:kind/:resource', serve('take_from_agent'))
  app.get('/agents/:agent/resources', serve('list_what_to_give'))
  app.get('/agents/:agent/permissions', serve('read_permissions', 200, ofAgent))
  app.put('/agents/:agent/permissions', serve('set_permission', 200, ofAgent))
  app.get('/agents/:agent/timers', serve('list_agent_timers'))
  app.post('/agents/:agent/timers', serve('set_agent_timer', 201))
  app.delete('/agents/:agent/timers/:timer', serve('cancel_agent_timer'))
  app.patch('/agents/:agent/timers/:timer', serve('postpone_agent_timer'))
  app.post('/agents/:agent/timers/:timer/restore', serve('restore_agent_timer'))
  app.post('/agents/:agent/webhook', serve('renew_agent_webhook', 201))
  app.put('/agents/:agent/budget', serve('set_agent_budget'))
  app.put('/agents/:agent/wake-limit', serve('set_agent_wake_limit'))
  app.post('/agents/:agent/put-away', serve('put_away_agent'))
  // The links that give a copy of a Wicamarade (ADR 0109).
  app.post('/agents/:agent/copies', serve('make_copy_link', 201))
  app.get('/copies', serve('list_copy_links'))
  app.delete('/copies/:link', serve('cut_copy_link'))
  app.post('/copies/read', serve('read_copy_link'))
  app.post('/copies/taken', serve('take_copy', 201))

  app.get('/shared', serve('list_shared_with_me'))
  app.get('/access/:kind/:id', serve('read_access', 200, thingShared))
  app.put('/access/:kind/:id', serve('give_access', 200, thingShared))
  app.delete('/access/:kind/:id', serve('take_access', 200, thingShared))
  app.post('/access/:kind/:id/links', serve('make_link', 201, thingShared))
  app.delete('/access/:kind/:id/links/:link', serve('close_link', 200, thingShared))

  // What someone has with others, at once.
  app.get('/around', serve('read_around'))
  // The people someone knows (ADR 0085), each named by their username.
  app.get('/people/:person', serve('read_person'))
  app.get('/contacts', serve('list_contacts'))
  app.put('/contacts/:person', serve('ask_contact'))
  app.delete('/contacts/:person', serve('remove_contact'))
  app.post('/contacts/:person/accept', serve('accept_contact'))
  app.post('/contacts/:person/refuse', serve('refuse_contact'))
  app.delete('/contacts/:person/request', serve('withdraw_contact_request'))
  app.put('/blocks/:person', serve('block_person'))
  app.delete('/blocks/:person', serve('unblock_person'))

  app.post('/setup/conversation', serve('open_setup_conversation'))
  app.post('/agents/new/conversation', serve('open_new_agent_conversation'))
  app.post('/conversations', serve('start_conversation', 201))
  app.get(
    '/conversations',
    serve('find_conversations', 200, ({ q }) => ({ query: q })),
  )
  app.get('/found', serve('search_messages', 200, searchOf))
  app.get('/conversations/:conversation/found', serve('search_messages', 200, searchOf))
  app.get('/conversations/:conversation', serve('read_conversation_details'))
  app.patch('/conversations/:conversation', serve('change_conversation'))
  app.delete('/conversations/:conversation', serve('trash_conversation'))
  // It names the room in its path, which says where the room lives when agents live apart.
  app.post('/conversations/:conversation/buttons', serve('make_button', 201))
  app.put('/conversations/:conversation/agent', serve('give_conversation_agent'))
  app.post('/conversations/:conversation/rewrite', serve('rewrite_conversation'))
  app.put('/conversations/:conversation/branch', serve('show_branch'))
  app.put('/conversations/:conversation/arrangement', serve('arrange_conversation'))
  app.post('/channels', serve('create_channel', 201))
  app.patch('/channels/:conversation', serve('change_channel'))
  app.post('/channels/:conversation/go-on', serve('let_agents_go_on'))
  // The question several agents answer apart, and the card of what they answered (ADR 0107).
  app.post('/wiconseils', serve('start_wiconseil', 201))
  app.post('/wiconseils/:conversation/card', serve('write_wiconseil_card'))
  app.post('/seen', serve('mark_seen'))
  // The notes (ADR 0058), each named by its path, its root first.
  app.get('/notes', serve('list_notes'))
  // Those of every agent of the person, to have a passage forgotten (ADR 0111).
  app.get('/notes/gathered', serve('gather_notes'))
  // Without an engine of scripts, nobody searches the notes.
  if (has('search_notes')) app.get('/notes/search', serve('search_notes', 200, noteSearch))
  app.get('/notes/note', serve('read_note', 200, lines))
  app.put('/notes/note', serve('save_note'))
  app.patch('/notes/note', serve('edit_note'))
  app.post('/notes/move', serve('move_note'))
  // The shelf of each room (ADR 0073), then each thing on one by its id.
  app.get('/conversations/:conversation/shelf', serve('list_shelf', 200, shelfSearch))
  app.post('/conversations/:conversation/shelf', serve('write_on_shelf', 201))
  app.post('/conversations/:conversation/shelf/folders', serve('make_shelf_folder', 201))
  app.put('/conversations/:conversation/shelf/folders', serve('move_on_shelf'))
  app.post('/conversations/:conversation/shelf/pages', serve('keep_page_on_shelf', 201))
  app.post('/conversations/:conversation/shelf/files', serve('keep_file_on_shelf', 201))
  app.put('/conversations/:conversation/shelf/open', serve('open_on_shelf'))
  // What a crab wears and what its room holds (ADR 0108).
  app.get('/agents/:agent/look', serve('read_look'))
  app.delete('/agents/:agent/look', serve('reset_look'))
  app.patch('/agents/:agent/look/crab', serve('dress_crab'))
  app.patch('/agents/:agent/look/room', serve('decorate_room'))
  app.put('/agents/:agent/look/picture', serve('hang_picture'))
  app.delete('/agents/:agent/look/picture', serve('take_down_picture'))
  app.post('/agents/:agent/look/undo', serve('undo_look'))
  // The sheet on the wall of each room (ADR 0102).
  app.get('/conversations/:conversation/sheet', serve('read_sheet'))
  app.post('/conversations/:conversation/sheet/steps', serve('add_steps', 201))
  app.patch('/conversations/:conversation/sheet/steps/:step', serve('change_step'))
  app.delete('/conversations/:conversation/sheet/steps/:step', serve('remove_step'))
  app.put('/conversations/:conversation/sheet/off', serve('take_down_sheet'))
  app.delete('/conversations/:conversation/sheet/off', serve('put_back_sheet'))
  app.get('/shelf/:thing', serve('read_from_shelf', 200, versionsOf))
  app.put('/shelf/:thing', serve('change_kept_page'))
  app.patch('/shelf/:thing', serve('rename_on_shelf'))
  app.delete('/shelf/:thing', serve('erase_from_shelf'))
  app.put('/shelf/:thing/text', serve('write_on_shelf'))
  app.patch('/shelf/:thing/text', serve('edit_on_shelf'))
  app.get('/shelf/:thing/versions', serve('list_text_versions'))
  app.get('/shelf/:thing/versions/:version', serve('read_from_shelf', 200, versionsOf))
  app.post('/shelf/:thing/versions/:version', serve('bring_back_text', 200, versionsOf))
  app.put('/shelf/:thing/off', serve('take_off_shelf'))
  app.delete('/shelf/:thing/off', serve('put_back_on_shelf'))
  app.post('/shelf/:thing/messages', serve('send_from_kept_page'))
  app.get('/conversations/:conversation/now', serve('read_channel_now'))
  app.get('/conversations/:conversation/messages', serve('read_messages', 200, pageOf))
  app.get('/conversations/:conversation/answer', serve('read_answer', 200, pageOf))
  app.post('/conversations/:conversation/messages', serve('send_to_conversation'))
  app.get('/conversations/:conversation/calls/:callId', serve('read_waiting_call'))
  app.get('/conversations/:conversation/calls/:callId/lasting', serve('read_lasting_permission'))
  app.post('/conversations/:conversation/decisions', serve('decide_call'))
  app.post('/conversations/:conversation/answers', serve('answer_question'))
  app.post('/conversations/:conversation/tool-answers', serve('answer_tool_question'))
  app.post('/conversations/:conversation/interrupt', serve('interrupt_conversation'))
  // The pages of Connectors, which the person's interface shows in its closed frame (ADR 0059).
  app.get('/conversations/:conversation/pages/:call', serve('read_page'))
  app.post('/conversations/:conversation/pages/:call/requests', serve('pass_page_request'))
  app.post('/conversations/:conversation/pages/:call/messages', serve('send_from_page'))
  app.post('/conversations/:conversation/resume', serve('resume_conversation'))

  app.get('/trash', serve('list_trash'))
  app.post('/trash/:conversation/restore', serve('restore_conversation'))
  app.delete('/trash/:conversation', serve('erase_conversation'))

  app.get('/settings/notifications', serve('read_notification_settings'))
  app.put('/settings/notifications', serve('set_notification_settings'))
  app.get('/settings/notification-channels', serve('list_notification_channels'))
  app.get('/settings/notifications/key', serve('read_notification_key'))
  app.get('/settings/notifications/waiting', serve('list_waiting_notifications'))
  app.post('/settings/notifications/test', serve('test_notifications'))
  app.post('/settings/notifications/devices', serve('add_notification_device'))
  app.put('/settings/notifications/devices', serve('turn_notification_device'))
  app.delete('/settings/notifications/devices', serve('remove_notification_device'))
  // Opened from the email, in the person's signed-in browser: back to the settings after.
  app.get(
    '/settings/notifications/confirm',
    reach('confirm_notification_address', (c, result) => {
      if (result instanceof Refusal)
        return result.error === 'UnknownConfirmation'
          ? c.redirect(`${notificationsPage}?error=UnknownConfirmation`, 303)
          : null
      const { confirmed } = result as { confirmed: string }
      return c.redirect(`${notificationsPage}?confirmed=${encodeURIComponent(confirmed)}`, 303)
    }),
  )
  app.get('/settings/permissions', serve('read_permissions', 200, ofPerson))
  app.put('/settings/permissions', serve('set_permission', 200, ofPerson))
  app.get('/settings/programs/:program/permissions', serve('read_permissions', 200, ofProgram))
  app.put('/settings/programs/:program/permissions', serve('set_permission', 200, ofProgram))
  app.get('/settings/programs', serve('list_programs'))
  app.delete('/settings/programs/:program', serve('disconnect_program'))
  app.get('/settings/consents', serve('list_texts_to_accept'))
  app.put('/settings/consents/:text', serve('accept_text'))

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
      const holds = async () => {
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
              { holds, topic: accessTopic(ownerIdOf(principal)) },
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
