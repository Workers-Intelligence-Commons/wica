// The trash (ADR 0027): deleting a conversation or an agent puts it here for 30 days, with an Undo
// right after. Here the person restores what they deleted, or erases it at once; Wica erases the
// rest 30 days after it came.

import type { ClientFailure, ConversationView } from '@workers-intelligence-commons/wica-client'

import { useResource, useTrash, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Checkbox,
  Dialog,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useBusy } from '../ui/busy.ts'
import { describe } from '../failures.ts'
import { navigate, type Route } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { Room } from '../rooms/Room.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { space } from '../ui/theme.ts'
import { useFocusFirstField } from '../ui/focus.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { Icon } from '@workers-intelligence-commons/icons'
import { Pressable } from 'react-native'
import {
  Aside,
  Empty,
  Failure,
  Heading,
  P,
  Page,
  PageBody,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
  TopBar,
  Unread,
} from '../ui/kit.tsx'

/** Days a deleted conversation or agent waits in the trash. */
export const TRASH_DAYS = 30

const DAY_MS = 86_400_000

/** A date as people read it, such as "3 December 2026". */
export const day = (date: Date) =>
  date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

const erasedOn = (deletedAt: string) =>
  day(new Date(new Date(deletedAt).getTime() + TRASH_DAYS * DAY_MS))

/** The page of a conversation, with its agent or without one. */
export const pageOf = (conversation: { readonly id: string; readonly agent: string | null }) =>
  conversation.agent === null
    ? ({ page: 'conversation', conversationId: conversation.id } satisfies Route)
    : ({ page: 'agent', agentId: conversation.id } satisfies Route)

/**
 * Deletes a conversation or an agent: it goes to the trash, the page goes home, and a notice
 * offers to take it back. Answers the problem to show, or `null`.
 */
export function useMoveToTrash() {
  const client = useWicaClient()
  const notice = useNotice()
  return async (id: string, name: string): Promise<string | null> => {
    const trashed = await client.trash(id)
    if (!trashed.ok) return describe(trashed.failure)
    navigate({ page: 'home' })
    notice({
      text: `“${name}” went to the trash, to be erased on ${erasedOn(new Date().toISOString())}.`,
      action: {
        label: 'Undo',
        run: async () => {
          const restored = await client.restore(id)
          if (restored.ok) navigate(pageOf(restored.value))
          // Another agent took its name meanwhile: its page asks for another one.
          else if (restored.failure._tag === 'NameTaken') navigate({ page: 'agent', agentId: id })
          else notice({ text: describe(restored.failure) })
        },
      },
    })
    return null
  }
}

/** A button that puts a conversation or a Wicamarade in the trash; a problem shows in a toast. */
export function DeleteButton(props: {
  readonly id: string
  readonly name: string
  /** Draws it as the last row of a menu, in red-ink, and closes that menu once it is done. */
  readonly row?: boolean
  readonly close?: () => void
}) {
  const moveToTrash = useMoveToTrash()
  const notice = useNotice()
  const [busy, setBusy] = useState(false)
  const label = `Put “${props.name}” in the trash`
  const put = () => {
    setBusy(true)
    void moveToTrash(props.id, props.name).then((problem) => {
      setBusy(false)
      if (props.close !== undefined && problem === null) props.close()
      if (problem !== null) notice({ text: problem, warn: true })
    })
  }
  if (props.row === true)
    return (
      <Pressable
        role="button"
        aria-busy={busy}
        onPress={busy ? undefined : put}
        style={classes('wic-menu-item wic-menu-danger wic-busy wic-focus')}
      >
        <Icon name="trash" size={16} />
        <WebText>Put it in the trash</WebText>
      </Pressable>
    )
  return <IconButton icon="trash" tip="down" label={label} busy={busy} onPress={put} />
}

/** What a row of the trash says of what it holds: what it is, and when Wica erases it. */
export function trashedLine(
  conversation: Pick<ConversationView, 'agent' | 'deletedAt'>,
  given: boolean,
): string {
  const kind = `${trashedKind(conversation)}${given ? ', given to the commons' : ''}`
  return conversation.deletedAt ? `${kind} · erased on ${erasedOn(conversation.deletedAt)}` : kind
}

export function Trash() {
  const trash = useTrash()
  // The conversations given to the commons, on the official instance only; elsewhere none.
  const given = useResource((client) => client.contributions())
  const givenIds = new Set(
    given.state === 'ready' ? given.value.contributions.map((c) => c.conversationId) : [],
  )
  return (
    <Room title="Trash" crab={null} icon="trash" views={[]} explain="trash-room" find={false}>
      <PageBody>
        <P>
          What you delete waits here for {TRASH_DAYS} days, then Wica erases it. Until then you can
          restore it as it was.
        </P>
        {trash.state === 'loading' ? (
          <Skeleton lines={4} label="Loading the trash" />
        ) : trash.state === 'failed' ? (
          <Unread onRetry={trash.reload}>{describe(trash.failure)}</Unread>
        ) : (
          <Trashed
            conversations={trash.value.conversations}
            given={givenIds}
            reload={trash.reload}
          />
        )}
      </PageBody>
    </Room>
  )
}

/** What a row of the trash holds, in the words of the interface. */
export const trashedKind = (conversation: Pick<ConversationView, 'agent'>): string =>
  conversation.agent === null
    ? 'quick question'
    : conversation.agent === 'agent'
      ? 'Wicamarade'
      : 'Wichild'

const nameOf = (conversation: Pick<ConversationView, 'title'>) => conversation.title || 'Untitled'

/** How many names a sentence says before it counts the rest. */
const NAMED = 5

/** The names of some conversations in a sentence, the first few when there are many. */
export function namesOf(conversations: readonly Pick<ConversationView, 'title'>[]): string {
  const said = conversations.slice(0, NAMED).map((c) => `“${nameOf(c)}”`)
  const more = conversations.length - said.length
  if (more > 0) return `${said.join(', ')} and ${more} more`
  return said.length < 2 ? said.join('') : `${said.slice(0, -1).join(', ')} and ${said.at(-1)}`
}

function Trashed(props: {
  readonly conversations: readonly ConversationView[]
  readonly given: ReadonlySet<string>
  readonly reload: () => Promise<void>
}) {
  const client = useWicaClient()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const busy = useBusy()
  const [failure, setFailure] = useState<string | null>(null)
  /** The agents whose name another agent took, which come back under a new name, one by one. */
  const [renaming, setRenaming] = useState<readonly ConversationView[]>([])
  const { conversations } = props
  const chosen = conversations.filter((c) => selected.has(c.id))
  const all = conversations.length > 0 && chosen.length === conversations.length

  if (conversations.length === 0) return <Empty>The trash is empty.</Empty>

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  /** Runs `act` on each chosen row, then says which failed. */
  const each = (
    key: string,
    act: (
      id: string,
    ) => Promise<{ readonly ok: true } | { readonly ok: false; failure: ClientFailure }>,
    rows: readonly ConversationView[] = chosen,
  ) =>
    busy.run(key, async () => {
      setFailure(null)
      const failed: ConversationView[] = []
      const taken: ConversationView[] = []
      for (const row of rows) {
        const done = await act(row.id)
        if (done.ok) continue
        if (done.failure._tag === 'NameTaken') taken.push(row)
        else failed.push(row)
      }
      // What failed stays chosen, ready to try again, and so does what a single row left alone.
      const acted = new Set(rows.map((row) => row.id))
      const stay = new Set(failed.map((row) => row.id))
      setSelected(new Set([...selected].filter((id) => !acted.has(id) || stay.has(id))))
      setRenaming(taken)
      setConfirming(false)
      await props.reload()
      if (failed.length > 0) setFailure(`Wica could not do it for ${namesOf(failed)}. Try again.`)
    })

  const agents = chosen.filter((c) => c.agent !== null).length
  const givenChosen = chosen.filter((c) => props.given.has(c.id)).length

  return (
    <Stack>
      {/* It stays at the top while the list scrolls, with what the chosen rows can do. */}
      <WebView style={classes('wica-list-bar')} role="group" aria-label="The chosen items">
        <Checkbox
          label="Select all"
          checked={all}
          onChange={() => setSelected(all ? new Set() : new Set(conversations.map((c) => c.id)))}
        />
        <WebText role="status" style={classes('wica-list-bar-words')}>
          {chosen.length === 0
            ? 'Choose what to restore or erase now.'
            : `${chosen.length} of ${conversations.length} chosen`}
        </WebText>
        <Row gap={space[2]}>
          <Button
            variant="ink"
            busy={busy.on('restore')}
            disabled={busy.any || chosen.length === 0}
            onClick={() => void each('restore', (id) => client.restore(id))}
            label="Restore"
          />
          <Button
            variant="quiet"
            disabled={busy.any || chosen.length === 0}
            onClick={() => setConfirming(true)}
            label="Erase now"
          />
        </Row>
      </WebView>
      {failure === null ? null : <Failure>{failure}</Failure>}
      <Rows>
        {conversations.map((c) => (
          <RowItem key={c.id}>
            <Checkbox
              label={c.title || 'Untitled'}
              checked={selected.has(c.id)}
              onChange={() => toggle(c.id)}
            />
            <Spacer />
            {/* What it is and when it goes stay together, so that a narrow row wraps them whole. */}
            <Aside>{trashedLine(c, props.given.has(c.id))}</Aside>
            <Button
              variant="quiet"
              busy={busy.on(c.id)}
              disabled={busy.any}
              aria-label={`Restore “${c.title || 'Untitled'}”`}
              onClick={() => void each(c.id, (id) => client.restore(id), [c])}
              label="Restore"
            />
          </RowItem>
        ))}
      </Rows>
      {renaming[0] ? (
        <RestoreUnderName
          key={renaming[0].id}
          conversation={renaming[0]}
          onClose={() => setRenaming(renaming.slice(1))}
          onRestored={async () => {
            setRenaming(renaming.slice(1))
            await props.reload()
          }}
        />
      ) : null}
      <Dialog title="Erase now" open={confirming} onClose={() => setConfirming(false)}>
        <Stack>
          <Heading level={3}>
            {chosen.length === 1 ? `“${nameOf(chosen[0]!)}”` : `${chosen.length} items`}
          </Heading>
          {chosen.length === 1 ? null : <P>{namesOf(chosen)}.</P>}
          <P>
            {chosen.length === 1 ? 'It is' : 'They are'} erased now, with every message. You cannot
            get {chosen.length === 1 ? 'it' : 'them'} back.
            {agents > 0
              ? ` A Wicamarade erased also ends its Wichilds, its timers and the addresses other services wake it through.`
              : ''}
            {givenChosen > 0
              ? ' What you gave to the commons stays there: the association erases it on request, as its texts say.'
              : ''}
          </P>
          <Row>
            <Button
              variant="primary"
              busy={busy.on('erase')}
              onClick={() => void each('erase', client.erase)}
              label="Erase now"
            />
            <Button variant="quiet" onClick={() => setConfirming(false)} label="Cancel" />
          </Row>
        </Stack>
      </Dialog>
    </Stack>
  )
}

/**
 * The page of a conversation or an agent opened by its address while it is in the trash: when
 * Wica erases it, and the way to restore it.
 */
export function InTrash(props: { readonly conversation: ConversationView }) {
  const { conversation } = props
  const client = useWicaClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const title = conversation.title || 'Untitled'
  const what = conversation.agent === null ? 'This conversation' : 'This Wicamarade'
  return (
    <Page>
      <TopBar title={title}>
        <Aside>in the trash</Aside>
      </TopBar>
      <PageBody>
        <P>
          {conversation.deletedAt
            ? `${what} is in the trash. Wica erases it on ${erasedOn(conversation.deletedAt)}, unless you restore it.`
            : `${what} is in the trash. Wica erases it unless you restore it.`}
        </P>
        <Row>
          <Button
            variant="primary"
            busy={busy}
            onClick={() => {
              setBusy(true)
              void client.restore(conversation.id).then((restored) => {
                setBusy(false)
                if (restored.ok) navigate(pageOf(restored.value), { replace: true })
                else if (restored.failure._tag === 'NameTaken') setRenaming(true)
                else setFailure(describe(restored.failure))
              })
            }}
            label="Restore"
          />
        </Row>
        <Failure>{failure}</Failure>
        {renaming ? (
          <RestoreUnderName
            conversation={conversation}
            onClose={() => setRenaming(false)}
            onRestored={(restored) => navigate(pageOf(restored), { replace: true })}
          />
        ) : null}
      </PageBody>
    </Page>
  )
}

/**
 * Asks a new name for an agent to restore, whose name another agent of the person took while it
 * was in the trash (ADR 0034), and restores it under that name.
 */
function RestoreUnderName(props: {
  readonly conversation: ConversationView
  readonly onClose: () => void
  readonly onRestored: (restored: ConversationView) => void | Promise<void>
}) {
  const client = useWicaClient()
  const [name, setName] = useState('')
  const box = useFocusFirstField()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const restore = async () => {
    if (busy || !name.trim()) return
    setBusy(true)
    setFailure(null)
    const restored = await client.restore(props.conversation.id, { name: name.trim() })
    setBusy(false)
    if (restored.ok) await props.onRestored(restored.value)
    else setFailure(describe(restored.failure))
  }
  return (
    <Dialog title="Restore under another name" open onClose={props.onClose}>
      <WebView ref={box as never}>
        <Stack>
          <P>
            Another of your Wicamarades is now named “{props.conversation.title}”. Give this one
            another name to restore it.
          </P>
          <TextInput
            label="New name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            required
            {...submitOnEnter(() => void restore())}
          />
          <Failure>{failure}</Failure>
          <Row>
            <Button
              variant="primary"
              busy={busy}
              disabled={!name.trim()}
              onClick={() => void restore()}
              label="Restore"
            />
            <Button variant="quiet" onClick={props.onClose} label="Cancel" />
          </Row>
        </Stack>
      </WebView>
    </Dialog>
  )
}
