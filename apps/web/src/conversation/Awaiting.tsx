// Who a Wicamarade waits for: while others work on what it gave them, its own room says so at the
// end of the conversation, one line each, with what each one does now and the way into its room.

import { useWords } from '../language/i18n.ts'
import { useEffect, useState } from 'react'
import { useAgents } from '@workers-intelligence-commons/wica-react'
import { Avatar } from '../rooms/Avatar.tsx'
import { useRoomStates } from '../rooms/watch.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { Link } from '../Link.tsx'
import { type Awaited, awaitedRow } from './another.ts'

/** How long a stop may take to show before the person may ask again. */
const STOP_MS = 10_000

/**
 * The button that stops a Wicamarade. Wica takes the stop at once, but the work ends a moment
 * later: until it does, the button says that it took.
 */
export function StopButton(props: {
  readonly replier: string
  readonly onStop: () => Promise<boolean>
}) {
  const t = useWords()

  const [stopping, setStopping] = useState(false)
  useEffect(() => {
    if (!stopping) return
    const timer = setTimeout(() => setStopping(false), STOP_MS)
    return () => clearTimeout(timer)
  }, [stopping])
  return (
    <IconButton
      icon="stop"
      word={stopping ? t('conversation:stopping') : t('conversation:stop')}
      label={t('conversation:stop2', { replier: props.replier })}
      busy={stopping}
      onPress={() => {
        setStopping(true)
        void props.onStop().then((taken) => {
          if (!taken) setStopping(false)
        })
      }}
    />
  )
}

export function Awaiting(props: {
  readonly conversationId: string
  readonly replier: string
  readonly awaited: readonly Awaited[]
  /** Stops it; absent when the person only reads the room. */
  readonly onStop?: (() => Promise<boolean>) | undefined
}) {
  const t = useWords()

  const { agents } = useAgents()
  const states = useRoomStates()
  const all = agents
  return (
    <WebView role="status" style={classes('wica-awaiting')}>
      <WebView style={classes('wica-awaiting-head')}>
        <WebText style={classes('wica-awaiting-words')}>
          {t('conversation:waitsFor2', { replier: props.replier })}
        </WebText>
        {props.onStop !== undefined && props.awaited.some((a) => a.holds) ? (
          <StopButton replier={props.replier} onStop={props.onStop} />
        ) : null}
      </WebView>
      <WebView role="list">
        {props.awaited.map((asked) => {
          const row = awaitedRow(asked, props.conversationId, all)
          const name = row?.name ?? asked.name ?? t('conversation:anotherWicamarade')
          const state = row === undefined ? undefined : states.get(row.id)
          const asks = state?.presence === 'waiting'
          const doing = asks
            ? t('steps:waitsForYou')
            : (state?.doing ?? t('conversation:hasNotAnsweredYet'))
          return (
            <WebView key={asked.callId} role="listitem">
              {row === undefined ? (
                <WebView style={classes('wica-awaiting-row')}>
                  <WebText style={classes('wica-row-title')}>{name}</WebText>
                </WebView>
              ) : (
                <Link
                  to={{ page: 'agent', agentId: row.id }}
                  label={t('conversation:goIntoItsRoom', { name, doing })}
                  classNames="wica-row wic-focus"
                >
                  <Avatar id={row.id} size={28} />
                  <WebView style={classes('wica-row-text')}>
                    <WebText style={classes('wica-row-title')}>{name}</WebText>
                    <WebText
                      style={classes(asks ? 'wica-row-line wica-row-asks' : 'wica-row-line')}
                    >
                      {doing}
                    </WebText>
                  </WebView>
                </Link>
              )}
            </WebView>
          )
        })}
      </WebView>
    </WebView>
  )
}
