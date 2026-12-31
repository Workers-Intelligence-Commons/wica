// The stories: what waits for the person, one thing at a time over the whole screen, answered where
// it shows, with a button or in their own words (the wica-interface skill, "What waits is a pile of
// stories"). They keep the list they opened with, so that what arrives meanwhile moves nothing
// under the person's hand: it waits on the pile.

import {
  useAction,
  useConversation,
  useModels,
  useResource,
  useWicaClient,
  type Resource,
} from '@workers-intelligence-commons/wica-react'
import type { AgentRow, ModelsView } from '@workers-intelligence-commons/wica-client'
import type { SeenMark } from '@workers-intelligence-commons/wica-client/api'
import { Button, Dialog } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { say, useWords } from '../language/i18n.ts'
import { MessageComposer, sentChoice, useChoice } from '../composer/MessageComposer.tsx'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { Markdown } from '../markdown/Markdown.tsx'
import { ToastSlot, useNotice } from '../notices.tsx'
import { ConnectionLine } from '../shell/ConnectionLine.tsx'
import { draftOf } from '../conversation/kept.ts'
import { answeredWords } from '../conversation/view.ts'
import { replaced, useReplaced } from '../ui/replaced.ts'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { LiveCrab } from './Avatar.tsx'
import { useInks } from './looks.tsx'
import { onlyReadsWords, useOnlyReadsFor } from './reads.ts'
import { givenMark } from '@workers-intelligence-commons/wica-client/api'
import { Face } from '../people/Face.tsx'
import { letsReadWords, useStanding } from '../people/standing.ts'
import { givenWords } from '../people/given.ts'
import { handleOf, usePeople } from '../people/people.ts'
import { useInSight, useSeen } from './use-seen.ts'
import {
  addressed,
  agentOf,
  draftFor,
  isNews,
  isTalk,
  keyOf,
  roomOf,
  seatOf,
  type Story,
  storyFrom,
  type Talk,
  tellsWords,
} from './waiting.ts'
import { answerStep } from './steps.ts'
import { WaitingSheet } from './WaitingSheet.tsx'
import { calledFor } from './Errand.tsx'
import { lettersOf } from '../ui/word-width.ts'

/** How long an answered story says so before the next one comes. */
const ANSWERED_MS = 1200
/** How long Wica takes at most to take a sentence as the answer to a request. */
const SENTENCE_MS = 2500

/** Whom a story is from, as its heading says it. */
const nameOf = (story: Story): string =>
  story.kind === 'contact'
    ? story.person.name
    : story.kind === 'credit'
      ? story.asked.person.name
      : story.kind === 'account'
        ? story.request.email
        : story.kind === 'given'
          ? story.name
          : story.kind === 'held'
            ? story.channel.title || say('common:untitled')
            : story.kind === 'program'
              ? (story.request.check?.agent ?? story.request.program ?? say('hall:aProgram'))
              : story.agent.name

/** What a story says once it no longer waits. */
function Over({ story }: { readonly story: Story }) {
  const t = useWords()
  if (story.kind === 'request') return <AnswerKept story={story} />
  if (story.kind === 'contact') return <ContactOver story={story} />
  return (
    <OverText>
      {story.kind === 'credit' || story.kind === 'account'
        ? t('hall:waitsNoMore')
        : story.kind === 'failure'
          ? t('hall:startedAgain')
          : story.kind === 'held'
            ? t('hall:goOn')
            : t('hall:answeredOver')}
    </OverText>
  )
}

/** The person said yes, no, or the other took their request back. */
function ContactOver({ story }: { readonly story: Extract<Story, { kind: 'contact' }> }) {
  const t = useWords()
  const { contacts } = usePeople()
  return (
    <OverText>
      {contacts.some(({ id }) => id === story.person.id)
        ? t('hall:inContacts', { name: story.person.name })
        : t('hall:requestNoMore')}
    </OverText>
  )
}

const OverText = (props: { readonly children: string }) => (
  <WebText role="status" style={classes('wica-result-text')}>
    {props.children}
  </WebText>
)

/** The answer the conversation kept, which may be the one given on another device just before. */
function AnswerKept({ story }: { readonly story: Extract<Story, { kind: 'request' }> }) {
  useWords()
  const { items } = useConversation(story.seat?.conversationId ?? story.agent.id)
  return <OverText>{answeredWords(items, story.request.callId)}</OverText>
}

export function Stories(props: {
  /** What waits now. */
  readonly stories: readonly Story[]
  /** The Wicamarades as they are now, such as with the model just picked for one. */
  readonly agents: readonly AgentRow[]
  /** The key of the story to begin with. */
  readonly from: string
  readonly onClose: () => void
}) {
  const t = useWords()
  const { onClose } = props
  const [list] = useState(props.stories)
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      list.findIndex((story) => keyOf(story) === props.from),
    ),
  )
  /** The stories shown since they opened: each keeps what the person began in it. */
  const [visited, setVisited] = useState<ReadonlySet<number>>(() => new Set([at]))
  const page = useRef<unknown>(null)
  const kept = list[at]!
  /** The story as its Wicamarade is now. */
  const live = (one: Story): Story => {
    const now = props.agents.find((agent) => agent.id === agentOf(one)?.id)
    return now !== undefined && 'agent' in one ? { ...one, agent: now } : one
  }
  const story = live(kept)
  const waits = new Set(props.stories.map(keyOf))
  const isOver = (one: Story) => !isNews(one) && !waits.has(keyOf(one))
  const over = isOver(story)
  // A story answered elsewhere is passed over, unless words the person wrote in it are still there.
  const goes = new Set(
    list.filter((one) => !isOver(one) || (isTalk(one) && draftOf(draftFor(one)) !== '')).map(keyOf),
  )
  const before = storyFrom(list, at, -1, goes)
  const after = storyFrom(list, at, 1, goes)
  const go = (to: number | null) => {
    if (to === null) return onClose()
    setVisited((all) => new Set([...all, to]))
    setAt(to)
  }

  // A press meant for a story does not act on the next one, nor on the page once they close.
  const box = () => page.current as HTMLElement | null
  const asks = story.kind === 'request' ? story.request.type : ''
  useReplaced(`${at} ${over} ${asks}`, box)
  useLayoutEffect(() => {
    const dialog = box()?.closest('dialog')
    if (dialog) replaced(dialog)
    return () => replaced(document.documentElement)
  }, [])

  // Where a low window scrolls the whole story, each one begins at its top.
  useLayoutEffect(() => {
    const element = box()
    if (element) element.scrollTop = 0
  }, [at])

  // The first story begins at its name, and so does one that follows a sheet whose button held the
  // focus and left with it. "Next" and the arrows keep the focus where it is.
  const opened = useRef(false)
  useEffect(() => {
    const active = document.activeElement
    // What a story put away held the focus of has lost it too.
    const lost = active === null || active === document.body || active.closest('.wica-away')
    if (opened.current && !lost) return
    opened.current = true
    const heading = box()?.querySelector<HTMLElement>(
      '.wica-story:not(.wica-away) .wica-story-name',
    )
    if (!heading) return
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }, [at])

  // On a phone the answers stay over the end of what they answer. With large text they would cover
  // the question itself: the story then begins at its sheet, whose label says who asks, until the
  // person scrolls.
  useEffect(() => {
    const element = box()?.querySelector<HTMLElement>('.wica-story:not(.wica-away)')
    const sheet = element?.querySelector('.wica-story-sheet')
    if (!element || !sheet) return
    let set = 0
    const begin = () => {
      const question = sheet.querySelector('.wic-question-text')
      const answers = sheet.querySelector('.wic-question-actions')
      if (!question || !answers || element.scrollTop !== set) return
      if (getComputedStyle(answers).position !== 'sticky') return
      const covers = answers.getBoundingClientRect().top < question.getBoundingClientRect().bottom
      if (!covers) return
      element.scrollTop += sheet.getBoundingClientRect().top - element.getBoundingClientRect().top
      set = element.scrollTop
    }
    // The ways to answer that arrive later make the answers taller.
    const sizes = new ResizeObserver(begin)
    sizes.observe(sheet)
    return () => sizes.disconnect()
  }, [at])

  /** Goes on after an answer, unless the person went to another story, or writes in this one. */
  const answered = useRef<(from: number) => void>(() => {})
  answered.current = (from) => {
    const field = box()?.querySelector<HTMLTextAreaElement>(
      '.wica-story-reply:not(.wica-away) .wic-composer-field',
    )
    if (from !== at || (field?.value ?? '').trim() !== '') return
    go(after)
  }
  useEffect(() => {
    if (!over) return
    const timer = setInterval(() => answered.current(at), ANSWERED_MS)
    return () => clearInterval(timer)
  }, [over, at])

  const onKey = (event: KeyboardEvent) => {
    const { target } = event
    // Escape closes the list of models open over the stories, not the stories with it.
    if (event.key === 'Escape' && event.currentTarget.querySelector('.wic-pop') !== null)
      event.preventDefault()
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if ((target as HTMLElement).closest('textarea, input, select, [role="dialog"]')) return
    if (event.key === 'ArrowRight' && after !== null) go(after)
    if (event.key === 'ArrowLeft' && before !== null) go(before)
  }
  const name = nameOf(story)
  return (
    <Dialog open onClose={onClose} title={t('hall:whatWaits')}>
      <WebView ref={page} style={classes('wica-stories')} {...({ onKeyDown: onKey } as object)}>
        <ConnectionLine />
        <WebView style={classes('wica-stories-marks')} aria-hidden>
          {list.map((one, i) => (
            <WebView
              key={keyOf(one)}
              style={classes(
                i <= at ? 'wica-stories-mark wica-stories-mark-on' : 'wica-stories-mark',
              )}
            />
          ))}
        </WebView>
        <WebView style={classes('wica-stories-slot')}>
          <ToastSlot />
        </WebView>
        <WebText role="status" style={classes('wica-hidden')}>
          {t('hall:storyOf', { at: at + 1, all: list.length, name })}
        </WebText>
        {list.map((one, i) =>
          visited.has(i) ? (
            <StorySheet key={keyOf(one)} story={live(one)} shown={i === at} over={isOver(one)} />
          ) : null,
        )}
        <WebView style={classes('wica-stories-foot')}>
          {before === null ? null : (
            <Button variant="quiet" onClick={() => go(before)} label={t('hall:back')} />
          )}
          {list.map((one, i) =>
            visited.has(i) && isTalk(one) && takesWords(one) ? (
              <Reply
                key={keyOf(one)}
                story={live(one) as Talk}
                stories={props.stories}
                shown={i === at}
                over={isOver(one)}
                onNext={() => answered.current(i)}
              />
            ) : null,
          )}
          <Button
            variant="ink"
            onClick={() => go(after)}
            label={after === null ? t('hall:finish') : t('hall:next')}
          />
        </WebView>
      </WebView>
    </Dialog>
  )
}

/** All the news of a story as seen, and nothing said before it that the person did not see. */
const markOf = ({ news, journal }: Extract<Story, { kind: 'result' }>): SeenMark => ({
  journal,
  upTo: 0,
  alone: news.flatMap(({ places }) => places),
})

/**
 * What a story shows, as seen: a question or a stop still waits, and only its notification leaves
 * the person's devices (ADR 0077). `null` for what is in no journal.
 */
function shownIn(story: Story): SeenMark | null {
  if (story.kind === 'given') return { journal: givenMark(story.given.room.id), upTo: 1, alone: [] }
  if (story.kind === 'result') return markOf(story)
  if (story.kind !== 'request' && story.kind !== 'failure') return null
  return story.at === undefined
    ? null
    : { journal: story.at.journal, upTo: 0, alone: [story.at.place] }
}

/** Who a story is from and what it says, or that it no longer waits. Put away, it keeps its form. */
function StorySheet(props: {
  readonly story: Story
  readonly shown: boolean
  readonly over: boolean
}) {
  const t = useWords()
  const { story, shown, over } = props
  const inkOf = useInks()
  const { personOf } = usePeople()
  // A step someone else wrote is from them, not from the Wicamarade of the room.
  const writer = story.kind === 'step' ? story.writer : null
  const agent = writer === null ? agentOf(story) : undefined
  const name = writer?.name ?? nameOf(story)
  const seen = useSeen()
  // News is read once it stayed in front of the person; a question stays until it is answered.
  const mark = shownIn(story)
  useInSight(shown && mark !== null, keyOf(story), () => {
    if (mark !== null) seen?.mark(mark)
  })
  return (
    <WebView style={classes(shown ? 'wica-story' : 'wica-story wica-away')}>
      <WebView
        style={classes(
          `wica-story-who${agent === undefined ? '' : ` wica-door-${inkOf(agent.id)}`}`,
        )}
      >
        {story.kind === 'contact' ? (
          <Face person={story.person} size={120} />
        ) : story.kind === 'credit' ? (
          <Face person={story.asked.person} size={120} />
        ) : writer?.kind === 'person' ? (
          <Face person={personOf(writer.id, writer.name)} size={120} />
        ) : agent === undefined ? (
          <Icon name={story.kind === 'program' ? 'plug' : 'users'} size={24} />
        ) : (
          <WebView style={classes('wica-story-crab')}>
            <LiveCrab id={agent.id} size={180} />
          </WebView>
        )}
        <WebText
          ref={lettersOf(name)}
          role="heading"
          aria-level={3}
          style={classes('wica-story-name')}
        >
          {name}
        </WebText>
        {!isTalk(story) || seatOf(story)?.channel === null ? null : (
          <LinkButton
            look="quiet"
            to={roomOf(story)}
            label={
              story.kind === 'held' || seatOf(story) !== undefined
                ? t('hall:goIntoChannel')
                : t('hall:goIntoItsRoom')
            }
          />
        )}
      </WebView>
      <WebView style={classes('wica-focal wica-story-sheet')}>
        {over ? (
          <Over story={story} />
        ) : story.kind === 'result' ? (
          <WebView style={classes('wica-result')}>
            <WebText style={classes('wica-tape')}>{tellsWords(story)}</WebText>
            {story.news.map((news) => (
              <Markdown key={news.key} text={news.text} />
            ))}
          </WebView>
        ) : story.kind === 'given' ? (
          <GivenSheet story={story} />
        ) : (
          <WaitingSheet waiting={story} />
        )}
      </WebView>
    </WebView>
  )
}

/** What someone shared with the person, and the way into it. */
function GivenSheet({ story }: { readonly story: Extract<Story, { kind: 'given' }> }) {
  const t = useWords()
  const { given, name, agent } = story
  const { room, by } = given
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{t('hall:shared')}</WebText>
      <WebText style={classes('wica-result-text')}>
        {t('hall:shares', { who: by.name, handle: handleOf(by), name, what: givenWords(given) })}
      </WebText>
      <LinkButton
        look="primary"
        to={
          agent === undefined
            ? { page: 'conversation', conversationId: room.id }
            : { page: 'agent', agentId: agent.id }
        }
        label={agent === undefined ? t('hall:goIntoChannel') : t('hall:goIntoItsRoom')}
      />
    </WebView>
  )
}

/**
 * Whether the person's words can go somewhere from the story: in a channel they are not in, only a
 * question takes them, and so in a Wiconseil, which asks once (ADR 0107).
 */
const takesWords = (story: Talk) =>
  (seatOf(story)?.channel !== null && seatOf(story)?.channel?.wiconseil === undefined) ||
  (story.kind === 'request' && story.request.type === 'question')

/** Whether a story asks the person's leave, which only a button gives (ADR 0096). */
const asksLeaveOf = (story: Talk) =>
  story.kind === 'request' &&
  (story.request.type === 'approval' ||
    (story.request.type === 'wait' && story.request.wait.for === 'agreement'))

/** Whether a story is a request with its answers under it, which the person presses. */
const hasAnswers = (story: Talk) => story.kind === 'request'

/** The conversation the person's words for a story go to, and what it runs with. */
const roomTalkOf = (story: Talk) => {
  const channel = story.kind === 'held' ? story.channel : seatOf(story)?.channel
  if (channel != null)
    return { id: channel.id, organizationId: channel.organizationId, model: null, reasoning: null }
  const agent = agentOf(story)!
  return {
    id: agent.id,
    organizationId: agent.organizationId,
    model: agent.model,
    reasoning: agent.reasoning ?? null,
  }
}

/**
 * The field that answers a story in the person's own words: a question takes them as its answer, a
 * request that asks for leave is set aside by them, since only a button allows it (ADR 0096), and
 * anything else is a message.
 */
function Reply(props: {
  readonly story: Talk
  readonly stories: readonly Story[]
  readonly shown: boolean
  readonly over: boolean
  readonly onNext: () => void
}) {
  const { story, over } = props
  const talk = roomTalkOf(story)
  const models = useModels(talk.organizationId ?? undefined)
  const reads = useOnlyReadsFor(talk.organizationId)
  const shared = useStanding(talk.id)
  const t = useWords()
  const name = nameOf(story)
  // On a phone the answers of a request take the room of the field, which one press brings back.
  const phone = useLayout() === 'phone'
  const [asked, setAsked] = useState(() => draftOf(draftFor(story)) !== '')
  const box = useRef<unknown>(null)
  const folds = phone && !asked && !over && hasAnswers(story)
  const writes = reads === null && (shared.talks || shared.owner === null)
  if (folds && writes)
    return (
      <WebView
        style={classes(`wica-story-reply wica-story-folded${props.shown ? '' : ' wica-away'}`)}
      >
        <Button
          variant="quiet"
          onClick={() => {
            // Drawn at once, so that the field takes the focus within the press: the keyboard of a
            // phone opens for nothing later.
            flushSync(() => setAsked(true))
            ;(box.current as HTMLElement | null)
              ?.querySelector<HTMLElement>('.wic-composer-field')
              ?.focus()
          }}
          label={asksLeaveOf(story) ? t('hall:writeInsteadShort') : t('hall:inYourWords')}
        />
      </WebView>
    )
  return (
    <WebView
      ref={box as never}
      style={classes(`wica-composer-quiet wica-story-reply${props.shown ? '' : ' wica-away'}`)}
    >
      {reads !== null ? (
        <WebText style={classes('wica-reads')}>{onlyReadsWords(reads.name, name)}</WebText>
      ) : !shared.talks && shared.owner !== null ? (
        <WebText style={classes('wica-reads')}>
          {letsReadWords(shared.owner, name, story.kind === 'held' || seatOf(story) !== undefined)}
        </WebText>
      ) : (
        <Field
          {...props}
          manages={shared.manages}
          story={story}
          over={over}
          talk={talk}
          models={models}
          name={name}
        />
      )}
    </WebView>
  )
}

function Field(props: {
  readonly story: Talk
  readonly stories: readonly Story[]
  readonly shown: boolean
  readonly over: boolean
  readonly onNext: () => void
  readonly talk: ReturnType<typeof roomTalkOf>
  readonly models: Resource<ModelsView>
  readonly name: string
  readonly manages: boolean
}) {
  const t = useWords()
  const { story, talk, name, shown, over } = props
  const client = useWicaClient()
  const seen = useSeen()
  const notice = useNotice()
  const keepModel = useAction(client.updateAgent)
  const agent = agentOf(story)
  const own = agent !== undefined && talk.id === agent.id
  // The model picked here is the Wicamarade's from then on, as in its room (ADR 0065).
  const choice = useChoice(
    props.models.state === 'ready' ? props.models.value : null,
    { model: talk.model, reasoning: talk.reasoning },
    own
      ? ({ model, reasoning }) =>
          void keepModel.run(talk.id, { model, reasoning: reasoning ?? 'default' })
      : undefined,
  )
  // Whoever only uses it reads what answers, and leaves the choice to who manages it (ADR 0082).
  const info = useResource((api) => api.conversationInfo(talk.id), talk.id)
  const told = info.state === 'ready' ? info.value.answersWith : undefined
  const answersWith = !own || (told === undefined && !props.manages) ? null : told
  const chooses = answersWith === undefined && info.state === 'ready'
  useEffect(() => {
    if (keepModel.failure) notice({ text: describe(keepModel.failure), warn: true })
  }, [keepModel.failure, notice])
  /** A sentence went to a request, which some requests do not take as their answer. */
  const [said, setSaid] = useState(false)
  /** The message went: the next story comes once the field is empty again. */
  const [sent, setSent] = useState(false)
  const next = useRef(props.onNext)
  next.current = props.onNext
  useEffect(() => {
    if (!sent) return
    // The person went on by themselves: coming back to this story, they stay in it.
    if (!shown) return setSent(false)
    const timer = setInterval(() => next.current(), 100)
    return () => clearInterval(timer)
  }, [sent, shown])
  useEffect(() => {
    if (!said || over || !shown) return
    const timer = setTimeout(() => {
      notice({ text: say('hall:readsOnceAnswered', { name: agent?.name ?? name }) })
      setSaid(false)
    }, SENTENCE_MS)
    return () => clearTimeout(timer)
  }, [said, over, shown, agent, name, notice])

  /** Says why nothing was sent; the composer keeps the words when the promise rejects. */
  const away = useRef(!shown)
  away.current = !shown
  const refused = (failure: Parameters<typeof describe>[0]) => {
    const why = describe(failure)
    const words = away.current ? t('hall:notSentTo', { name, why }) : why
    notice({ text: words, warn: true })
    return new Error(words)
  }
  const words =
    !over && asksLeaveOf(story)
      ? t('hall:writeInstead', { name })
      : t('hall:answerInWords', { name })
  return (
    <MessageComposer
      label={words}
      placeholder={words}
      models={props.models}
      choice={choice}
      answersWith={answersWith}
      draft={draftFor(story)}
      speaks={{ room: talk.id, organizationId: null }}
      onSend={async (text) => {
        if (story.kind === 'step' && !over) {
          const answered = await answerStep(
            client,
            talk.id,
            story.step,
            text,
            story.writer,
            calledFor(story),
          )
          if (!answered.ok) throw refused(answered.failure)
          return
        }
        if (story.kind === 'request' && story.request.type === 'question' && !over) {
          const { callId } = story.request
          const answer = { callId, answer: { kind: 'text', text } } as const
          const given = await client.answer(story.seat?.conversationId ?? talk.id, answer)
          if (!given.ok) throw refused(given.failure)
          return
        }
        const taken = await client.send(talk.id, {
          parts: [{ type: 'text', text: addressed(text, story, props.stories) }],
          ...(chooses ? sentChoice(choice) : {}),
        })
        if (!taken.ok) throw refused(taken.failure)
        if (story.kind === 'result') seen?.mark(markOf(story))
        // A request says itself whether the sentence answered it: then it waits no more.
        if (story.kind === 'request' && !over) setSaid(true)
        else setSent(true)
      }}
    />
  )
}
