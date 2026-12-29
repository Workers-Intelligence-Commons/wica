// The views of a room's dock (the wica-interface skill, "The right dock"), in the order of its
// tabs: the shelf, where what is worth keeping stays, what Wica told the person there, the notes the
// Wicamarade keeps for itself, the machines it reaches, and the whole conversation as Markdown, with
// everything the room folds or leaves out.

import { Icon } from '@workers-intelligence-commons/icons'
import { useConversation, useResource } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useMemo, useState } from 'react'
import { say, useWords } from '../language/i18n.ts'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useNoticeLog } from '../notices.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty, Help, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { markdownFileName, timeOf } from './backroom.ts'
import type { DockView } from './Room.tsx'
import { Shelf } from '../shelf/Shelf.tsx'
import { SHELF_VIEW } from '../shelf/room.ts'
import { usedInAll, wholeConversation } from './whole.ts'

/** Every toast of the room, with its time, so that nothing is lost when a toast leaves. */
function Told(props: { readonly place: string }) {
  const t = useWords()
  const toasts = useNoticeLog(props.place)
  if (toasts.length === 0) return <Empty>{t('rooms:nothingTold')}</Empty>
  return (
    <WebView role="list" style={classes('wica-steps')}>
      {toasts.map((toast, i) => (
        <WebView key={i} role="listitem" style={classes('wica-step-line')}>
          <Icon name={toast.warn === true ? 'warning' : 'info'} size={20} />
          <WebText
            style={classes(
              toast.warn === true ? 'wica-step-text wica-step-failed' : 'wica-step-text',
            )}
          >
            {toast.text}
          </WebText>
          <WebText style={classes('wica-step-time')}>{timeOf(toast.at)}</WebText>
        </WebView>
      ))}
    </WebView>
  )
}

/** One note of the Wicamarade, with its text (ADR 0058). */
function NoteText(props: { readonly path: string; readonly name: string }) {
  const t = useWords()
  const note = useResource((client) => client.note(props.path), props.path)
  if (note.state === 'loading') return <Skeleton lines={2} label={t('rooms:loadingNote')} />
  if (note.state === 'failed')
    return <Unread onRetry={note.reload}>{describe(note.failure)}</Unread>
  return (
    <WebView style={classes('wica-doc')}>
      <Icon name="notebook" size={20} />
      <WebText style={classes('wica-doc-title')}>{props.name}</WebText>
      <WebText style={classes('wica-pre')}>{note.value.text}</WebText>
    </WebView>
  )
}

/** The notes of one folder of the Wicamarade, then those of the folders under it. */
function NoteFolder(props: { readonly folder: string; readonly root: string }) {
  const t = useWords()
  const listed = useResource((client) => client.notes(props.folder), props.folder)
  if (listed.state === 'loading') return <Skeleton lines={3} label={t('rooms:loadingNotes')} />
  if (listed.state === 'failed')
    return <Unread onRetry={listed.reload}>{describe(listed.failure)}</Unread>
  const notes = listed.value.notes ?? []
  const folders = listed.value.folders.filter((f): f is string => typeof f === 'string')
  if (props.folder === props.root && notes.length === 0 && folders.length === 0)
    return <Empty>{t('rooms:noNotes')}</Empty>
  return (
    <>
      {notes.map((note) => (
        <NoteText key={note.path} path={note.path} name={note.path.slice(props.root.length)} />
      ))}
      {folders.map((folder) => (
        <NoteFolder key={folder} folder={folder} root={props.root} />
      ))}
    </>
  )
}

/** What the Wicamarade wrote to keep: its notes, its general note among them. */
function TextsWritten(props: { readonly agentId: string }) {
  const t = useWords()
  const root = `agent/${props.agentId}/`
  return (
    <>
      <Help>{t('rooms:notesExplained')}</Help>
      <NoteFolder folder={root} root={root} />
    </>
  )
}

/** The person's machines, which their Wicamarades reach. */
function Machines() {
  const t = useWords()
  const machines = useResource((client) => client.machines())
  if (machines.state === 'loading') return <Skeleton lines={3} label={t('rooms:loadingMachines')} />
  if (machines.state === 'failed')
    return <Unread onRetry={machines.reload}>{describe(machines.failure)}</Unread>
  if (machines.value.machines.length === 0)
    return (
      <WebView style={classes('wica-dock-empty')}>
        <Empty>{t('rooms:noMachine')}</Empty>
        <LinkButton
          look="ink"
          label={t('rooms:addMachine')}
          to={{ page: 'settings', place: { group: 'you', section: 'machines' } }}
        />
      </WebView>
    )
  return (
    <WebView role="list" style={classes('wica-steps')}>
      {machines.value.machines.map((m) => (
        <WebView key={m.id} role="listitem" style={classes('wica-step-line')}>
          <Icon name="desktop-tower" size={20} />
          <WebText style={classes('wica-step-text')}>
            {m.name}
            {m.description ? ` · ${m.description.os}` : ''}
          </WebText>
          <WebText style={classes('wica-step-time')}>
            {m.online ? t('rooms:machineOn') : t('rooms:machineOff')}
          </WebText>
        </WebView>
      ))}
    </WebView>
  )
}

/** Everything the conversation holds, as Markdown, to read, copy or download. */
function WholeConversation(props: {
  readonly conversationId: string
  readonly title: string
  readonly replier: string
}) {
  const t = useWords()
  const { items, isLoading } = useConversation(props.conversationId)
  const [copied, setCopied] = useState(false)
  const { title, replier } = props
  // `t` changes with the language, in which both are written.
  const text = useMemo(
    () => wholeConversation({ title, replier, items }),
    [title, replier, items, t],
  )
  const used = useMemo(() => usedInAll(items), [items, t])
  if (isLoading) return <Skeleton lines={4} label={t('rooms:loadingConversation')} />
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
    const link = document.createElement('a')
    link.href = url
    link.download = markdownFileName(title)
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <WebView style={classes('wica-md')}>
      {used === null ? null : <WebText style={classes('wica-md-used')}>{used}</WebText>}
      <WebView style={classes('wica-md-actions')}>
        <IconButton
          icon={copied ? 'check' : 'copy'}
          word={copied ? t('rooms:copied') : t('rooms:copy')}
          label={t('rooms:copyWhole')}
          onPress={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        />
        <IconButton
          icon="download-simple"
          word={t('rooms:download')}
          label={t('rooms:downloadWhole')}
          onPress={download}
        />
      </WebView>
      <WebText style={classes('wica-pre wica-md-text')}>{text}</WebText>
    </WebView>
  )
}

/** The views of a room's dock. `agentId`: the Wicamarade, `null` for a quick question. */
export function backRoomViews(room: {
  readonly conversationId: string
  readonly agentId: string | null
  readonly title: string
  readonly replier: string
  /** The path of the room's page, where its toasts were shown. */
  readonly place: string
  /** The room is someone else's, whose machines are not the person's. */
  readonly theirs?: boolean
}): DockView[] {
  const { conversationId, agentId, title, replier } = room
  const views: DockView[] = [
    {
      id: SHELF_VIEW,
      icon: 'scroll',
      label: say('rooms:shelf'),
      word: say('rooms:shelfWord'),
      render: () => <Shelf />,
    },
    {
      id: 'told',
      icon: 'bell',
      label: say('rooms:told'),
      word: say('rooms:toldWord'),
      render: () => <Told place={room.place} />,
    },
  ]
  if (agentId !== null)
    views.push({
      id: 'notes',
      icon: 'file-text',
      label: say('rooms:notes', { name: replier }),
      word: say('rooms:notesWord'),
      render: () => <TextsWritten agentId={agentId} />,
    })
  if (room.theirs !== true)
    views.push({
      id: 'machines',
      icon: 'desktop-tower',
      label: say('rooms:machines'),
      word: say('rooms:machines'),
      render: () => <Machines />,
    })
  views.push({
    id: 'transcript',
    icon: 'markdown-logo',
    label: say('rooms:transcript'),
    word: say('rooms:transcriptWord'),
    render: () => (
      <WholeConversation conversationId={conversationId} title={title} replier={replier} />
    ),
  })
  return views
}
