// A Wiconseil (ADR 0107): several Wicamarades answer one question, each without seeing the others'
// answers, then one of them writes the card that says where they agree and where they do not. Its room
// holds that card, on the one sheet of the screen, over a row for each Wicamarade: what it does now,
// what it waits for, and its whole answer one press away. How they worked is the channel's own
// conversation, behind one button.

import {
  cardWriter,
  type ChannelNowView,
  type WiconseilView,
  wiconseilWords,
} from '@workers-intelligence-commons/wica-client/api'
import { type ConversationView, seatId } from '@workers-intelligence-commons/wica-client'
import { Button, Dialog, Skeleton, TextArea } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import {
  useAction,
  useAgents,
  useConversation,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Spoken } from '../composer/Passages.tsx'
import { useArrival } from '../conversation/arrival.ts'
import { StopButton } from '../conversation/Awaiting.tsx'
import type { SeatFeed } from '../conversation/channel-turns.ts'
import { failureWords } from '../conversation/failure-words.ts'
import { RequestSheet } from '../conversation/RequestSheet.tsx'
import { conversationView, isRequest } from '../conversation/view.ts'
import { describe } from '../failures.ts'
import { listed } from '../language/format.ts'
import { useWords } from '../language/i18n.ts'
import { Markdown } from '../markdown/Markdown.tsx'
import { navigate } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { MateCrab } from '../people/Face.tsx'
import { firstNameOf, handleOf, usePeople, useRooms } from '../people/people.ts'
import { inOrganization } from '../shell/organization.tsx'
import { useHasMessageField } from '../shell/message-field.ts'
import { Failure, Help, P, Row, Stack } from '../ui/kit.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { WindowFoot } from '../ui/WindowFoot.tsx'
import { MemberBoxes } from './MemberBoxes.tsx'

/** Begins what the journal of whoever writes the card says it was asked by. */
const CARD_ASKED = 'card-asked:'

type Part = { readonly type: string; readonly text?: string }
const textOf = (parts: readonly Part[]) =>
  parts.flatMap((part) => (part.type === 'text' && part.text ? [part.text] : [])).join('\n\n')

/** Whether the Wicamarade already took up the request for the card. */
const tookCard = (feed: SeatFeed | undefined) =>
  feed?.items.some((item) =>
    (item.meta?.['wake'] as { readonly said?: string } | undefined)?.said?.startsWith(CARD_ASKED),
  ) === true

type Room = {
  readonly info: ConversationView
  readonly wiconseil: WiconseilView
  readonly members: readonly string[]
  readonly feeds: readonly SeatFeed[]
  /** What the Wicamarades of others do, whose own work only their person reads. */
  readonly now: ChannelNowView | null
  /** Whether the person may do more than read it. */
  readonly mayWrite: boolean
}

/** The room's body: the card and the answers, or `work`, the conversation they come from. */
export function Wiconseil(props: Room & { readonly work: ReactNode }) {
  const t = useWords()
  const [atWork, setAtWork] = useState(false)
  // A message the person comes for, from the search, is in the conversation.
  const arrival = useArrival()
  useEffect(() => {
    if (arrival !== null) setAtWork(true)
  }, [arrival])
  const turn = (
    <WebView style={classes('wica-wiconseil-turn')}>
      <Button
        variant="quiet"
        onClick={() => setAtWork(!atWork)}
        label={atWork ? t('wiconseil:backToCard') : t('wiconseil:howTheyWorked')}
      />
    </WebView>
  )
  if (!atWork) return <CardAndAnswers {...props} turn={turn} />
  return (
    <>
      {turn}
      {props.work}
    </>
  )
}

function CardAndAnswers(props: Room & { readonly turn: ReactNode }) {
  const t = useWords()
  useHasMessageField(false)
  const { info, wiconseil, members, feeds, now, mayWrite } = props
  const { nameOf } = useRooms()
  const { items, isLoading } = useConversation(info.id)
  const { question, answers, card, unreached } = useMemo(
    () => wiconseilWords(info.id, items),
    [info.id, items],
  )
  const seats = useMemo(
    () =>
      new Map(
        feeds.map((feed) => [feed.agent, { feed, view: conversationView(feed.items, feed.live) }]),
      ),
    [feeds],
  )
  if (isLoading && question === null)
    return (
      <WebView style={classes('wica-wiconseil')}>
        <Skeleton lines={6} label={t('wiconseil:theCard')} />
      </WebView>
    )
  const named = (id: string) => nameOf(id) ?? t('people:aWicamarade')
  const works = (id: string) =>
    seats.get(id)?.view.working === true || now?.working.includes(id) === true
  const waits = (id: string) =>
    seats.get(id)?.view.waiting === true || now?.waiting.includes(id) === true
  const { asked } = wiconseil
  const writer = asked?.writer ?? null
  const writes = writer !== null && works(writer)
  // It waits for the person, or did not take the request up yet, as when it is on a break: another
  // one can be asked meanwhile.
  const delayed =
    writer !== null &&
    !writes &&
    (waits(writer) || (seats.has(writer) && !tookCard(seats.get(writer)?.feed)))
  // Its place does not answer, and asking another one does nothing yet.
  const held = writer !== null && !writes && !delayed && now?.cardHeld === true
  const next = cardWriter(members, new Set(answers.keys()), writer)
  const missing = members.filter((id) => asked !== null && !asked.of.includes(id))
  const busy = members.some((id) => works(id) || waits(id))
  return (
    <WebView style={classes('wica-wiconseil')}>
      {question === null ? null : (
        <WebView style={classes('wica-wiconseil-question')}>
          <Spoken text={textOf(question.parts)} />
        </WebView>
      )}
      <WebView
        role="region"
        aria-label={t('wiconseil:theCard')}
        style={classes('wica-result wica-wiconseil-card')}
      >
        <WebText role="heading" aria-level={2} style={classes('wica-tape')}>
          {t('wiconseil:theCard')}
        </WebText>
        {card !== null ? (
          <>
            <Markdown text={textOf(card.parts)} />
            <Help>
              {[
                t('wiconseil:writtenBy', { name: named(card.agent) }),
                ...(missing.length === 0
                  ? []
                  : [
                      t('wiconseil:without', {
                        count: missing.length,
                        names: listed(missing.map(named)),
                      }),
                    ]),
              ].join(' ')}
            </Help>
          </>
        ) : (
          <>
            <WebView role="status">
              <P>
                {writes || delayed
                  ? t('wiconseil:isWriting', { name: named(writer!) })
                  : writer !== null
                    ? t(held ? 'wiconseil:notReachable' : 'wiconseil:wroteNone', {
                        name: named(writer),
                      })
                    : t('wiconseil:answered', { count: answers.size, all: members.length })}
              </P>
            </WebView>
            {writes ? null : held ? (
              <Help>{t('wiconseil:anotherLater')}</Help>
            ) : next === null ? (
              <Help>{t('wiconseil:noOneYet')}</Help>
            ) : (
              <>
                {writer === null && busy ? (
                  <Help>{t('wiconseil:writesOnceAll', { name: named(members[0]!) })}</Help>
                ) : null}
                {mayWrite ? (
                  <WriteNow
                    channel={info.id}
                    words={t(
                      answers.size === members.length
                        ? 'wiconseil:fromAll'
                        : writer === null && busy
                          ? 'wiconseil:withoutWaiting'
                          : 'wiconseil:fromThose',
                      { name: named(next) },
                    )}
                    // While they still answer, the card comes by itself and nothing asks for a press.
                    calm={busy || delayed}
                  />
                ) : null}
              </>
            )}
          </>
        )}
      </WebView>
      <WebView role="list" aria-label={t('wiconseil:each')} style={classes('wica-members')}>
        {members.map((id) => (
          <Answer
            key={id}
            channel={info.id}
            id={id}
            name={named(id)}
            text={(answers.get(id) ?? []).map((item) => textOf(item.parts)).join('\n\n')}
            answered={answers.has(id)}
            late={card !== null && missing.includes(id)}
            unreached={unreached.has(id)}
            works={works(id)}
            waits={waits(id)}
            view={seats.get(id)?.view}
            mayWrite={mayWrite}
          />
        ))}
      </WebView>
      <Help>{t('wiconseil:oneQuestion')}</Help>
      {props.turn}
    </WebView>
  )
}

/** Has the card made from the answers given so far. */
function WriteNow(props: {
  readonly channel: string
  readonly words: string
  readonly calm: boolean
}) {
  const t = useWords()
  const client = useWicaClient()
  const notice = useNotice()
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Help>{props.words}</Help>
      <Row>
        <Button
          variant={props.calm ? 'quiet' : 'primary'}
          busy={busy}
          onClick={() => {
            setBusy(true)
            void client.writeWiconseilCard(props.channel).then((done) => {
              setBusy(false)
              if (!done.ok) notice({ text: describe(done.failure), warn: true })
            })
          }}
          label={t('wiconseil:writeNow')}
        />
      </Row>
    </>
  )
}

/** One Wicamarade that takes part: what it does now, then its answer, open under its name. */
function Answer(props: {
  readonly channel: string
  readonly id: string
  readonly name: string
  readonly text: string
  readonly answered: boolean
  /** The card was written without its answer. */
  readonly late: boolean
  /** Wica could not hand it the question. */
  readonly unreached: boolean
  readonly works: boolean
  readonly waits: boolean
  /** What its seat holds; absent for one of someone else. */
  readonly view: ReturnType<typeof conversationView> | undefined
  readonly mayWrite: boolean
}) {
  const t = useWords()
  const { id, name, answered, view, mayWrite } = props
  const client = useWicaClient()
  const interrupt = useAction(client.interrupt)
  const resume = useAction(client.resume)
  const notice = useNotice()
  const { met, me, personOf } = usePeople()
  const paused = useAgents().agents.find((agent) => agent.id === id)?.stopped === true
  const [open, setOpen] = useState(false)
  const seat = seatId(props.channel, id)
  const other = met.get(id)
  const owner = other === undefined || other.owner === me?.id ? null : personOf(other.owner)
  const last = view?.entries.at(-1)
  const requests = mayWrite ? (view?.entries.filter(isRequest) ?? []) : []
  const failed = last?.type === 'failure'
  const stopped = last?.type === 'interrupted' || (last?.type === 'assistant' && last.stopped)
  const doing = answered
    ? t(props.late ? 'wiconseil:answeredAfter' : 'wiconseil:hasAnswered')
    : props.waits
      ? owner === null
        ? t('wiconseil:waitsForYou')
        : t('wiconseil:waitsFor', { who: firstNameOf(owner) })
      : props.works
        ? t('wiconseil:works')
        : failed
          ? t('wiconseil:failed')
          : stopped
            ? t('wiconseil:stopped')
            : props.unreached
              ? t('wiconseil:notReached')
              : paused
                ? t('wiconseil:onBreak')
                : t('wiconseil:notYet')
  const line = (
    <>
      <MateCrab id={id} size={38} working={props.works} />
      <WebView style={classes('wica-member-name')}>
        <WebText style={classes('wica-strong')}>{name}</WebText>
        <WebText style={classes('wica-handle')}>
          {owner === null ? doing : `${t('people:of', { who: handleOf(owner) })} · ${doing}`}
        </WebText>
      </WebView>
    </>
  )
  return (
    <WebView role="listitem">
      <WebView style={classes('wica-member')}>
        {answered ? (
          <WebPressable
            role="button"
            aria-expanded={open}
            aria-label={`${t(open ? 'wiconseil:closeAnswer' : 'wiconseil:readAnswer', { name })}, ${doing}`}
            onPress={() => setOpen(!open)}
            style={classes('wica-wiconseil-line wic-focus')}
          >
            {line}
            <Icon name={open ? 'eye-slash' : 'eye'} size={20} />
          </WebPressable>
        ) : (
          <WebView style={classes('wica-wiconseil-line')}>{line}</WebView>
        )}
        {props.works && owner === null && mayWrite ? (
          <StopButton replier={name} onStop={async () => (await interrupt.run(seat)).ok} />
        ) : null}
      </WebView>
      {requests.map((request) => (
        <RequestSheet key={request.key} conversationId={seat} from={name} request={request} />
      ))}
      {!answered && !props.works && (failed || stopped) ? (
        <>
          {failed ? <P>{failureWords(last.text).text}</P> : null}
          {/* No message goes here, so nothing else would have it answer. */}
          {owner === null && mayWrite && !paused ? (
            <Row>
              <Button
                variant="quiet"
                busy={resume.pending > 0}
                onClick={() =>
                  void resume.run(seat).then((done) => {
                    if (!done.ok) notice({ text: describe(done.failure), warn: true })
                  })
                }
                label={t('failures:resume')}
              />
            </Row>
          ) : null}
        </>
      ) : null}
      {open ? (
        <WebView style={classes('wica-wiconseil-answer')}>
          <Markdown text={props.text} />
        </WebView>
      ) : null}
    </WebView>
  )
}

/** A new Wiconseil: its question, and the Wicamarades it asks. */
export function NewWiconseil(props: {
  readonly open: boolean
  readonly onClose: () => void
  readonly organizationId: string | null
}) {
  const t = useWords()
  const client = useWicaClient()
  const { agents } = useRooms()
  const { rooms } = usePeople()
  // One the person may only read answers nothing they ask.
  const here = agents.filter(
    (a) => inOrganization(a, props.organizationId) && rooms.get(a.id)?.level !== 'see',
  )
  const [question, setQuestion] = useState('')
  // A set keeps the order they were chosen in, and the first one writes the card.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // Sent again after an answer lost on the way, it starts nothing twice. What was changed since is
  // another question.
  const action = useRef({ id: crypto.randomUUID() as string, asked: '' })
  const [first] = chosen
  const ready = question.trim() !== '' && chosen.size > 1
  const start = async () => {
    if (busy || !ready) return
    setBusy(true)
    setFailure(null)
    const body = { question: question.trim(), agents: [...chosen] }
    const asked = JSON.stringify(body)
    const id = ['', asked].includes(action.current.asked) ? action.current.id : crypto.randomUUID()
    action.current = { id, asked }
    const made = await client.startWiconseil({ ...body, action: id })
    setBusy(false)
    if (!made.ok) return setFailure(describe(made.failure))
    action.current = { id: crypto.randomUUID(), asked: '' }
    setQuestion('')
    setChosen(new Set())
    props.onClose()
    navigate({ page: 'conversation', conversationId: made.value.id })
  }
  return (
    <Dialog title={t('wiconseil:start')} open={props.open} onClose={props.onClose}>
      <Stack>
        <P>{t('wiconseil:what')}</P>
        {here.length < 2 ? (
          <P>{t('wiconseil:tooFew')}</P>
        ) : (
          <>
            <TextArea
              label={t('wiconseil:question')}
              hint={t('wiconseil:questionHint')}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              required
            />
            <WebText style={classes('wica-strong')}>{t('wiconseil:whoTakesPart')}</WebText>
            <MemberBoxes agents={here} chosen={chosen} onChange={setChosen} />
            <Failure>{failure}</Failure>
            <WindowFoot
              says={
                <Help>
                  {first === undefined || chosen.size < 2
                    ? t('wiconseil:chooseTwo')
                    : t('wiconseil:willWrite', {
                        name: here.find(({ id }) => id === first)?.name ?? t('people:aWicamarade'),
                      })}
                </Help>
              }
            >
              <Button
                variant="primary"
                busy={busy}
                disabled={!ready}
                onClick={() => void start()}
                label={t('wiconseil:ask')}
              />
            </WindowFoot>
          </>
        )}
      </Stack>
    </Dialog>
  )
}
