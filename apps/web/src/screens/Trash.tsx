// The trash (ADR 0027): deleting a conversation or an agent puts it here for 30 days, with an Undo
// right after. Here the person restores what they deleted, or erases it at once; Wica erases the
// rest 30 days after it came.

import type { ConversationView } from '@workers-intelligence-commons/wica-client'
import { useResource, useTrash, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Checkbox, Dialog, Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { navigate, type Route } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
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
  TopBar,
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
      text: `“${name}” is in the trash. Wica erases it on ${erasedOn(new Date().toISOString())}.`,
      action: {
        label: 'Undo',
        run: async () => {
          const restored = await client.restore(id)
          if (restored.ok) navigate(pageOf(restored.value))
          else notice({ text: describe(restored.failure) })
        },
      },
    })
    return null
  }
}

/** A button that deletes a conversation or an agent, with the problem beside it. */
export function DeleteButton(props: { readonly id: string; readonly name: string }) {
  const moveToTrash = useMoveToTrash()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  return (
    <>
      <Button
        variant="quiet"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void moveToTrash(props.id, props.name).then((problem) => {
            setBusy(false)
            setFailure(problem)
          })
        }}
      >
        Delete
      </Button>
      {failure ? <Failure>{failure}</Failure> : null}
    </>
  )
}

export function Trash() {
  const trash = useTrash()
  // The conversations given to the commons, on the official instance only; elsewhere none.
  const given = useResource((client) => client.contributions())
  const givenIds = new Set(
    given.state === 'ready' ? given.value.contributions.map((c) => c.conversationId) : [],
  )
  return (
    <Page>
      <TopBar title="Trash" />
      <PageBody>
        <P>
          What you delete waits here for {TRASH_DAYS} days, then Wica erases it. Until then you can
          restore it as it was.
        </P>
        {trash.state === 'loading' ? (
          <Skeleton lines={4} label="Loading the trash" />
        ) : trash.state === 'failed' ? (
          <Failure>{describe(trash.failure)}</Failure>
        ) : (
          <Trashed
            conversations={trash.value.conversations}
            given={givenIds}
            reload={trash.reload}
          />
        )}
      </PageBody>
    </Page>
  )
}

function Trashed(props: {
  readonly conversations: readonly ConversationView[]
  readonly given: ReadonlySet<string>
  readonly reload: () => Promise<void>
}) {
  const client = useWicaClient()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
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
  const each = async (act: (id: string) => Promise<{ readonly ok: boolean }>) => {
    setBusy(true)
    setConfirming(false)
    setFailure(null)
    const failed: string[] = []
    for (const row of chosen) if (!(await act(row.id)).ok) failed.push(row.title)
    setSelected(new Set())
    await props.reload()
    setBusy(false)
    if (failed.length > 0)
      setFailure(`Wica could not do it for ${failed.map((t) => `“${t}”`).join(', ')}. Try again.`)
  }

  const agents = chosen.filter((c) => c.agent !== null).length
  const givenChosen = chosen.filter((c) => props.given.has(c.id)).length

  return (
    <Stack>
      <Row>
        <Checkbox
          label="Select all"
          checked={all}
          onChange={() => setSelected(all ? new Set() : new Set(conversations.map((c) => c.id)))}
        />
        <Aside>{chosen.length > 0 ? `${chosen.length} selected` : ''}</Aside>
        <Spacer />
        <Button
          variant="ink"
          disabled={busy || chosen.length === 0}
          onClick={() => void each(client.restore)}
        >
          Restore
        </Button>
        <Button
          variant="quiet"
          disabled={busy || chosen.length === 0}
          onClick={() => setConfirming(true)}
        >
          Erase now
        </Button>
      </Row>
      <Failure>{failure}</Failure>
      <Rows>
        {conversations.map((c) => (
          <RowItem key={c.id}>
            <Checkbox
              label={c.title || 'Untitled'}
              checked={selected.has(c.id)}
              onChange={() => toggle(c.id)}
            />
            <Aside>
              {c.agent === null ? 'conversation' : c.agent === 'agent' ? 'agent' : 'sub-agent'}
              {props.given.has(c.id) ? ', given to the commons' : ''}
            </Aside>
            <Spacer />
            <Aside>{c.deletedAt ? `erased on ${erasedOn(c.deletedAt)}` : ''}</Aside>
          </RowItem>
        ))}
      </Rows>
      <Dialog title="Erase now" open={confirming} onClose={() => setConfirming(false)}>
        <Stack>
          <Heading level={3}>
            {chosen.length === 1 ? `“${chosen[0]?.title ?? ''}”` : `${chosen.length} items`}
          </Heading>
          <P>
            {chosen.length === 1 ? 'It is' : 'They are'} erased now, with every message. You cannot
            get {chosen.length === 1 ? 'it' : 'them'} back.
            {agents > 0
              ? ` An agent erased also ends its sub-agents, its timers and the addresses other services wake it through.`
              : ''}
            {givenChosen > 0
              ? ' What you gave to the commons stays there: the association erases it on request, as its texts say.'
              : ''}
          </P>
          <Row>
            <Button variant="primary" disabled={busy} onClick={() => void each(client.erase)}>
              Erase now
            </Button>
            <Button variant="quiet" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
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
  const title = conversation.title || 'Untitled'
  const what = conversation.agent === null ? 'This conversation' : 'This agent'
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
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void client.restore(conversation.id).then((restored) => {
                setBusy(false)
                if (restored.ok) navigate(pageOf(restored.value), { replace: true })
                else setFailure(describe(restored.failure))
              })
            }}
          >
            Restore
          </Button>
        </Row>
        <Failure>{failure}</Failure>
      </PageBody>
    </Page>
  )
}
