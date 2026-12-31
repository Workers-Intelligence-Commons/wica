// One turn of a conversation, drawn (the wica-interface skill, "The whole conversation, in the
// order it happened"): the Wicamarade's crab, the line of its work that opens onto its steps, what
// waits for the person, and the answer. The turn keeps what the person opened and closed by hand.

import { say, useWords } from '../language/i18n.ts'
import { Words } from '../language/Words.tsx'
import {
  Exchange,
  Step,
  StepText,
  Thought,
  Turn,
  Work,
} from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { Crab, type State } from '@workers-intelligence-commons/wica-crab'
import type { ReactNode } from 'react'
import { LinkButton } from '../Link.tsx'
import { Markdown } from '../markdown/Markdown'
import { plainMessage } from '@workers-intelligence-commons/wica-client/passage'
import { Spoken } from '../composer/Passages.tsx'
import { Empty, Help, Ledger, P } from '../ui/kit.tsx'
import { useWears } from '../rooms/looks.tsx'
import { useYolo } from '../rooms/yolo.tsx'
import { timeOf } from '../rooms/backroom.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { GIVE_TASK } from './another.ts'
import { failureWords } from './failure-words.ts'
import type { Folds } from './folds.ts'
import { plainReceived, plainSent } from './plain.ts'
import { PageFrame } from '../pages/PageFrame.tsx'
import { Kept } from '../shelf/Kept.tsx'
import { Parts } from './Parts.tsx'
import { Said } from './Said.tsx'
import { useSought } from './sought.ts'
import {
  beginning,
  durationWords,
  stepIcon,
  stepNote,
  stepTitle,
  stoppedWords,
} from './step-words.ts'
import {
  endsDrawn,
  hasWork,
  hiddenWords,
  opensByItself,
  type Step as StepEntry,
  type Times,
  type Turn as TurnEntries,
  wentWrong,
  workLine,
} from './turns.ts'
import type { ConversationView, Entry } from './view.ts'

/** The size the crab is drawn at; the stylesheet shrinks it with its column on a phone. */
export const CRAB = 78

export function TurnView(props: {
  readonly turn: TurnEntries
  /** What the person opened, closed or is reading. */
  readonly folds: Folds
  readonly view: ConversationView
  readonly times: Times
  readonly conversationId: string
  /** The Wicamarade whose crab stands beside the turn; `null` for a quick question. */
  readonly crab: string | null
  /** The crab of Wica that answers, by what it does: it stands beside the turn, not `crab`. */
  readonly figure?: (state: State) => ReactNode
  /** Whether its work stays folded while a request waits, until the person opens it. */
  readonly folded?: boolean
  /** What its crab does. */
  readonly state: State
  readonly replier: string
  /**
   * In a channel, the name of the Wicamarade the turn is of: the line of its work says it, since
   * the crab alone does not tell whose it is.
   */
  readonly named?: string
  readonly provider?: string | undefined
  /** Whoever answers what waits, when it is not the person, such as "an admin of Acme". */
  readonly readsFor?: string | undefined
  /** Draws an entry that is not a step: a reply, a request, a failure. */
  readonly draw: (entry: Entry, midway: boolean) => ReactNode
  readonly entering: (entry: Entry) => boolean
  /** The button that stops the work, while it goes on. */
  readonly stop: ReactNode
  /** Who the Wicamarade waits for, at the end of the turn. */
  readonly awaiting: ReactNode
  /** The conversations a task may have been given to. */
  readonly isRoom: (conversationId: string) => boolean
  /** The name of another Wicamarade, by its conversation; `null` when gone. */
  readonly senderName: (conversationId: string) => string | null
  /** Whether several people act in the room. */
  readonly several?: boolean
}) {
  const t = useWords()

  const { turn, view } = props
  const several = props.several === true
  const sought = useSought()
  const { folds } = props
  const inWork = hasWork(turn)
  const steps = turn.steps.map((step) => (
    <StepRow
      key={step.key}
      step={step}
      ms={props.times.steps.get(step.key)}
      open={
        sought(hiddenWords(step)) ||
        folds.isOpen(step.key, step.type === 'reasoning' && step.streaming)
      }
      onToggle={(key, open, line) => folds.toggle(key, open, line, turn.key)}
      replier={props.replier}
      provider={props.provider}
      senderName={props.senderName}
      several={several}
      entering={props.entering(step)}
      draw={props.draw}
      room={
        step.type === 'tool' &&
        step.tool === GIVE_TASK &&
        props.isRoom(`${props.conversationId}/${step.callId}`)
          ? `${props.conversationId}/${step.callId}`
          : null
      }
    />
  ))
  const yolo = useYolo(props.crab)
  const wears = useWears(props.crab)
  const worked = workLine(turn, view, props.times, props.senderName, several)
  const title =
    props.readsFor !== undefined && turn.requests.length > 0
      ? t('conversation:waitsFor222', { readsFor: props.readsFor })
      : worked.title
  const line = {
    ...worked,
    title:
      props.named === undefined
        ? title
        : say('steps:stepAbout', { step: props.named, subject: title }),
  }
  const open =
    turn.steps.some((step) => sought(hiddenWords(step))) ||
    folds.isOpen(turn.key, props.folded !== true && opensByItself(turn, view))
  // A turn that only speaks says what it does under what it wrote, where the reply's own icons come.
  const now = turn.running ? (
    <Work
      speaker={props.replier}
      title={line.title}
      running
      open={false}
      onToggle={() => {}}
      action={props.stop}
    />
  ) : null
  return (
    <Turn
      {...(props.figure
        ? { figure: props.figure(props.state) }
        : props.crab === null
          ? {}
          : {
              figure: (
                <Crab
                  seed={props.crab}
                  wears={wears}
                  size={CRAB}
                  state={props.state}
                  bandana={yolo}
                />
              ),
            })}
    >
      {inWork ? (
        <Work
          speaker={props.replier}
          title={line.title}
          // An open work in progress shows its steps: counting them too would say it twice.
          {...(turn.running && open ? {} : { summary: line.summary })}
          alert={line.alert}
          running={turn.running}
          open={open}
          onToggle={(element) => folds.toggle(turn.key, !open, element)}
          action={turn.running ? props.stop : null}
        >
          {steps}
        </Work>
      ) : turn.steps.length > 0 ? (
        <WebView role="list">{steps}</WebView>
      ) : null}
      {/* The pages its calls showed stay in sight, before what it says of them (ADR 0059). */}
      {turn.steps.flatMap((step) => {
        const shown = step.type === 'tool' ? view.pages.get(step.callId) : undefined
        return shown === undefined
          ? []
          : [
              <PageFrame
                key={`page:${shown.callId}`}
                conversationId={props.conversationId}
                page={shown}
                maker={props.replier}
                newest={turn.newest}
                running={turn.running}
              />,
            ]
      })}
      <Kept steps={turn.steps} running={turn.running} />
      {turn.answer.map((entry, i) => props.draw(entry, i < turn.answer.length - 1))}
      {inWork ? null : now}
      {turn.requests.map((entry) => props.draw(entry, false))}
      {/* A reply that was stopped says so itself, and the closed line says a stop during a step. */}
      {endsDrawn(turn).map((entry) => props.draw(entry, false))}
      {props.awaiting}
    </Turn>
  )
}

/** One step, closed on its line or open on all of it. */
function StepRow(props: {
  readonly step: StepEntry
  readonly ms: number | undefined
  readonly open: boolean
  readonly onToggle: (key: string, open: boolean, line: HTMLElement) => void
  readonly replier: string
  readonly provider: string | undefined
  readonly senderName: (conversationId: string) => string | null
  readonly several: boolean
  readonly entering: boolean
  readonly draw: (entry: Entry, midway: boolean) => ReactNode
  /** The room of the Wicamarade the step gave a task to. */
  readonly room: string | null
}) {
  const t = useWords()

  const { step, open, entering } = props
  const fold = {
    open,
    entering,
    failed: wentWrong(step),
    onToggle: (line: HTMLElement) => props.onToggle(step.key, !open, line),
  }
  switch (step.type) {
    case 'assistant':
      return <StepText entering={entering}>{props.draw(step, true)}</StepText>
    case 'reasoning': {
      const time = props.ms === undefined ? undefined : durationWords(props.ms)
      return (
        <Step
          {...fold}
          icon={<Icon name="brain" size={20} />}
          title={t('conversation:thought')}
          note={
            step.stopped
              ? stoppedWords(step.stopped, props.senderName, props.several)
              : open
                ? time
                : beginning(step.text)
          }
        >
          <Thought writing={step.streaming}>
            <Markdown text={step.text} streaming={step.streaming} />
          </Thought>
        </Step>
      )
    }
    case 'tool':
      return (
        <Step
          {...fold}
          icon={<Icon name={stepIcon(step.tool)} size={20} />}
          title={stepTitle(step)}
          note={stepNote(step, props.several)}
        >
          <Exchange
            sides={[
              {
                name: t('conversation:sent'),
                content: (
                  <Said
                    plain={plainSent(step.input)}
                    nothing={t('conversation:nothingItSentNoDetails')}
                  />
                ),
              },
              ...(step.output === null
                ? []
                : [
                    {
                      name: t('conversation:received'),
                      content:
                        step.output.length === 0
                          ? t('conversation:nothingCameBack')
                          : step.output.map((part, i) =>
                              part.type === 'text' ? (
                                <Said
                                  key={i}
                                  plain={plainReceived(part.text)}
                                  nothing={t('conversation:nothingCameBack')}
                                />
                              ) : (
                                <Parts key={i} parts={[part]} />
                              ),
                            ),
                    },
                  ]),
            ]}
          />
          <WebView style={classes('wica-step-foot')}>
            {/* The exact name, as its service gives it. */}
            <Help>
              <Words
                of="conversation:withTheTool"
                values={{ time: timeOf(step.at), tool: step.tool }}
                parts={{ a: <Ledger /> }}
              />
            </Help>
            {props.room === null ? null : (
              <LinkButton
                look="quiet"
                to={{ page: 'agent', agentId: props.room }}
                label={t('conversation:goIntoItsRoom2')}
              />
            )}
          </WebView>
        </Step>
      )
    case 'answered':
      return (
        <Step
          {...fold}
          icon={<Icon name="question" size={20} />}
          title={
            props.several
              ? step.question === ''
                ? t('conversation:askedAQuestion')
                : t('conversation:asked', { question: step.question })
              : step.question === ''
                ? t('conversation:askedYouAQuestion')
                : t('conversation:askedYou', { question: step.question })
          }
          note={beginning(plainMessage(step.text))}
        >
          <WebView style={classes('wica-answered')}>
            <WebText style={classes('wica-answered-by')}>
              {props.several ? t('conversation:theAnswer') : t('conversation:youAnswered')}
            </WebText>
            <Spoken text={step.text} />
          </WebView>
        </Step>
      )
    case 'failure': {
      const words = failureWords(step.text, props.provider)
      return (
        <Step
          {...fold}
          icon={<Icon name="warning" size={20} />}
          title={t('conversation:couldNotGoOn')}
          note={words.text}
        >
          <P>{words.text}</P>
          {words.detail === null ? null : (
            <WebText style={classes('wica-details')}>{words.detail}</WebText>
          )}
        </Step>
      )
    }
    case 'interrupted':
      return (
        <StepText>
          <Empty>{stoppedWords(step.stopped, props.senderName, props.several)}.</Empty>
        </StepText>
      )
    case 'compacted':
      return (
        <StepText>
          <Empty>
            {t('conversation:summarizedTheConversationUpToHere', { replier: props.replier })}
          </Empty>
        </StepText>
      )
  }
}
