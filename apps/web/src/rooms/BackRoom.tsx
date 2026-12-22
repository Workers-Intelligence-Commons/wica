// The views of a room's dock (the wica-interface skill, "The right dock"), in the order of its
// tabs: what Wica told the person there, the texts the Wicamarade wrote, the machines it reaches,
// and the whole conversation as Markdown, with everything the room folds or leaves out.

import { Icon } from '@workers-intelligence-commons/icons'
import { useConversation, useResource } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useMemo, useState } from 'react'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useNoticeLog } from '../notices.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { markdownFileName, timeOf } from './backroom.ts'
import type { DockView } from './Room.tsx'
import { wholeConversation } from './whole.ts'

/** Every toast of the room, with its time, so that nothing is lost when a toast leaves. */
function Told(props: { readonly place: string }) {
  const toasts = useNoticeLog(props.place)
  if (toasts.length === 0)
    return (
      <Empty>
        Nothing yet. The short messages Wica shows at the top of this room are kept here.
      </Empty>
    )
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

/** What the Wicamarade wrote to keep: its memory. */
function TextsWritten(props: { readonly agentId: string }) {
  const memory = useResource((client) => client.memory(props.agentId), props.agentId)
  if (memory.state === 'loading') return <Skeleton lines={3} label="Loading its texts" />
  if (memory.state === 'failed')
    return <Unread onRetry={memory.reload}>{describe(memory.failure)}</Unread>
  if (memory.value.text.trim() === '') return <Empty>It wrote nothing to keep yet.</Empty>
  return (
    <WebView style={classes('wica-doc')}>
      <Icon name="notebook" size={20} />
      <WebText style={classes('wica-doc-title')}>Its notes</WebText>
      <WebText style={classes('wica-pre')}>{memory.value.text}</WebText>
    </WebView>
  )
}

/** The person's machines, which their Wicamarades reach. */
function Machines() {
  const machines = useResource((client) => client.machines())
  if (machines.state === 'loading') return <Skeleton lines={3} label="Loading your machines" />
  if (machines.state === 'failed')
    return <Unread onRetry={machines.reload}>{describe(machines.failure)}</Unread>
  if (machines.value.machines.length === 0)
    return (
      <WebView style={classes('wica-dock-empty')}>
        <Empty>No machine yet.</Empty>
        <LinkButton
          look="ink"
          label="Add a machine"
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
          <WebText style={classes('wica-step-time')}>{m.online ? 'on' : 'off'}</WebText>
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
  const { items, isLoading } = useConversation(props.conversationId)
  const [copied, setCopied] = useState(false)
  const { title, replier } = props
  const text = useMemo(() => wholeConversation({ title, replier, items }), [title, replier, items])
  if (isLoading) return <Skeleton lines={4} label="Loading the conversation" />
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
      <WebView style={classes('wica-md-actions')}>
        <IconButton
          icon={copied ? 'check' : 'copy'}
          word={copied ? 'Copied' : 'Copy'}
          label="Copy the whole conversation"
          onPress={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        />
        <IconButton
          icon="download-simple"
          word="Download"
          label="Download the whole conversation"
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
}): DockView[] {
  const { conversationId, agentId, title, replier } = room
  const views: DockView[] = [
    {
      id: 'told',
      icon: 'bell',
      label: 'What Wica told you here',
      word: 'Notices',
      render: () => <Told place={room.place} />,
    },
  ]
  if (agentId !== null)
    views.push({
      id: 'texts',
      icon: 'file-text',
      label: `Texts ${replier} wrote`,
      word: 'Texts',
      render: () => <TextsWritten agentId={agentId} />,
    })
  views.push({
    id: 'machines',
    icon: 'desktop-tower',
    label: 'Machines',
    word: 'Machines',
    render: () => <Machines />,
  })
  views.push({
    id: 'markdown',
    icon: 'markdown-logo',
    label: 'The whole conversation',
    word: 'Full text',
    render: () => (
      <WholeConversation conversationId={conversationId} title={title} replier={replier} />
    ),
  })
  return views
}
