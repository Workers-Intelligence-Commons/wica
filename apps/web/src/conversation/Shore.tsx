// A Wicamarade asleep or on a break, at the shore (ADR 0057): its crab stands apart from the
// conversation, between it and the field, on a small scene of sun, sea and sand cut in paper. It
// says what happens when the person writes, and thinks a silly thought in a bubble the screen
// reader leaves out, since it says nothing the person needs. The house crab never stands here.

import { useWords } from '../language/i18n.ts'
import { Crab, type Pause, ShoreScene } from '@workers-intelligence-commons/wica-crab'
import { Button } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useWears } from '../rooms/looks.tsx'
import { useYolo } from '../rooms/yolo.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { drawn, thoughtsOf } from './shore-words.ts'

const upperFirst = (words: string) => words.charAt(0).toLocaleUpperCase() + words.slice(1)

export function Shore(props: {
  /** The Wicamarade, whose crab stands at the shore. */
  readonly id: string
  readonly name: string
  /** Asleep after a silence, or on a break the person gave it with the activity drawn for it. */
  readonly doing: 'asleep' | Pause
  /** Whoever may write here and end the break, when the person only reads the room. */
  readonly readsFor?: string | undefined
  /** Whoever ends the break, when the person writes here and may not. */
  readonly resumer?: string | undefined
  /** Ends the break. */
  readonly onResume?: () => void
}) {
  const t = useWords()

  const asleep = props.doing === 'asleep'
  const yolo = useYolo(props.id)
  const wears = useWears(props.id)
  // One thought for as long as the crab stays at the shore.
  const [thought] = useState(() => drawn(thoughtsOf(props.doing), Math.random()))
  return (
    <WebView
      role="status"
      dataSet={{ shore: props.doing }}
      style={classes(`wica-shore${asleep ? ' wica-shore-asleep' : ''}`)}
    >
      <ShoreScene className="wica-shore-scene" />
      <WebView style={classes('wica-shore-crab')}>
        <Crab seed={props.id} wears={wears} size={128} state={props.doing} bandana={yolo} />
      </WebView>
      <WebView aria-hidden style={classes('wica-shore-thought')}>
        <WebView style={classes('wica-shore-dot wica-shore-dot-small')} />
        <WebView style={classes('wica-shore-dot')} />
        <WebText style={classes('wica-shore-bubble')}>{thought}</WebText>
      </WebView>
      <WebView style={classes('wica-shore-words')}>
        <WebText role="heading" aria-level={2} style={classes('wica-shore-title')}>
          {asleep
            ? t('conversation:isAsleep', { name: props.name })
            : t('conversation:isOnABreak', { name: props.name })}
        </WebText>
        <WebText style={classes('wica-shore-text')}>
          {props.readsFor !== undefined
            ? asleep
              ? t('conversation:itWakesUpWhenSomeoneWrites')
              : t('conversation:canResumeIt', { who: upperFirst(props.readsFor) })
            : asleep
              ? t('conversation:writeToWakeItUpIt')
              : props.resumer === undefined
                ? t('conversation:whatYouWriteWaitsUntilYou')
                : t('conversation:whatYouWriteWaitsUntilResumes', { resumer: props.resumer })}
        </WebText>
        {props.onResume ? (
          <WebView style={classes('wica-shore-action')}>
            <Button onClick={props.onResume} label={t('conversation:resumeIt')} />
          </WebView>
        ) : null}
      </WebView>
    </WebView>
  )
}
