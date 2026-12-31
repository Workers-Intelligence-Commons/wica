// The earlier conversations of a thread (ADR 0057), above the one that goes on: each as it ended,
// to read, under a large red line that gives the date and time the next one began. The person sees
// the last one at once, and the ones before it one click at a time.

import { useWords } from '../language/i18n.ts'
import { Button, Skeleton, Turn as TurnBox } from '@workers-intelligence-commons/components'
import { useJournalItems } from '@workers-intelligence-commons/wica-react'
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { LiveCrab } from '../rooms/Avatar.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { useArrival, useCame } from './arrival.ts'
import { useFolds } from './folds.ts'
import { dayWords } from './shore-words.ts'
import { TurnView } from './TurnView.tsx'
import { timesOf, turnsOf } from './turns.ts'
import { conversationView, type Entry } from './view.ts'

/** The large red line between two conversations of a thread, with when the later one began. */
export function ThreadDay(props: { readonly at: Date }) {
  return (
    <WebView role="separator" style={classes('wica-thread-day')}>
      <WebText role="heading" aria-level={2} style={classes('wica-thread-day-words')}>
        {dayWords(props.at)}
      </WebText>
    </WebView>
  )
}

/** When the conversation whose items these are began: its first item, or now when it has none. */
export const beganAt = (items: readonly { readonly at: string }[]): Date =>
  items[0] === undefined ? new Date() : new Date(items[0].at)

/** One earlier conversation, to read only. */
function EarlierConversation(props: {
  readonly journal: string
  readonly crab: string | null
  readonly replier: string
  readonly draw: (entry: Entry, conversationId: string) => ReactNode
  readonly isRoom: (room: string) => boolean
  /** The name of a Wicamarade by its id, such as one that stopped a reply (ADR 0060). */
  readonly senderName: (conversationId: string) => string | null
}) {
  const t = useWords()

  const { items, isLoading } = useJournalItems(props.journal)
  const view = useMemo(() => conversationView(items, new Map()), [items])
  const turns = useMemo(() => turnsOf(view), [view])
  const times = useMemo(() => timesOf(items, turns), [items, turns])
  const box = useRef<unknown>(null)
  const folds = useFolds(box, [])
  useCame(box, { here: (journal) => journal === props.journal, settled: !isLoading, turns, folds })
  if (isLoading)
    return <Skeleton lines={3} label={t('conversation:loadingAnEarlierConversation')} />
  const draw = (entry: Entry) => props.draw(entry, props.journal)
  return (
    <WebView ref={box as never} dataSet={{ earlier: props.journal }}>
      {turns.map((turn) => (
        <Fragment key={turn.key}>
          {turn.start === null ? null : (
            <WebView style={classes('wica-past')}>
              {turn.start.type === 'agent' ? (
                <TurnBox figure={<LiveCrab id={turn.start.from} size={78} />}>
                  {draw(turn.start)}
                </TurnBox>
              ) : (
                draw(turn.start)
              )}
            </WebView>
          )}
          {turn.steps.length + turn.requests.length + turn.answer.length + turn.ends.length > 0 ? (
            <WebView style={classes('wica-past')}>
              <TurnView
                turn={turn}
                folds={folds}
                view={view}
                times={times}
                conversationId={props.journal}
                crab={props.crab}
                state="rest"
                replier={props.replier}
                draw={draw}
                entering={() => false}
                isRoom={props.isRoom}
                senderName={props.senderName}
                stop={null}
                awaiting={null}
              />
            </WebView>
          ) : null}
        </Fragment>
      ))}
    </WebView>
  )
}

/**
 * The earlier conversations of the thread, the last one shown, each followed by the line of the one
 * after it. `began` is when each conversation after them began: the next earlier one, or the one
 * that goes on.
 */
export function EarlierConversations(props: {
  /** The journals of the earlier conversations, oldest first. */
  readonly journals: readonly string[]
  /** When the conversation that goes on began. */
  readonly currentBegan: Date
  readonly crab: string | null
  readonly replier: string
  readonly draw: (entry: Entry, conversationId: string) => ReactNode
  readonly isRoom: (room: string) => boolean
  /** The name of a Wicamarade by its id, such as one that stopped a reply (ADR 0060). */
  readonly senderName: (conversationId: string) => string | null
}) {
  const t = useWords()

  const [shown, setShown] = useState(1)
  const count = props.journals.length
  const came = props.journals.indexOf(useArrival()?.journal ?? '')
  useEffect(() => {
    if (came !== -1) setShown((n) => Math.max(n, count - came))
  }, [came, count])
  const from = Math.max(0, props.journals.length - shown)
  const visible = props.journals.slice(from)
  if (visible.length === 0) return null
  return (
    <>
      {from > 0 ? (
        <WebView style={classes('wica-thread-more')}>
          <Button
            onClick={() => setShown((n) => n + 1)}
            label={t('conversation:showTheConversationBefore')}
          />
        </WebView>
      ) : null}
      {visible.map((journal, i) => (
        <Fragment key={journal}>
          <EarlierConversation
            journal={journal}
            crab={props.crab}
            replier={props.replier}
            draw={props.draw}
            isRoom={props.isRoom}
            senderName={props.senderName}
          />
          {i === visible.length - 1 ? (
            <ThreadDay at={props.currentBegan} />
          ) : (
            <NextDay journal={visible[i + 1] as string} />
          )}
        </Fragment>
      ))}
    </>
  )
}

/** The line before an earlier conversation, dated by its first item. */
function NextDay(props: { readonly journal: string }) {
  const { items } = useJournalItems(props.journal)
  return items.length === 0 ? null : <ThreadDay at={beganAt(items)} />
}
