// A conversation, of a Wicamarade or without one (ADR 0023): its journal kept current, the text
// the model writes as it writes it, the calls that wait for the person, and the composer. Each
// turn shows its steps in the order they happened, folded under one line once the answer is there
// (the wica-interface skill). Editing an earlier message or answering again rewrites the conversation in place
// (ADR 0033), which the page shows once Wica did it. An action that fails says so in a toast.

import { say, useWords } from '../language/i18n.ts'
import {
  type ConversationView,
  type Item,
  journalId,
  journalOf,
  type ModelsView,
  seatId,
  sleepsAt,
  type Versions as Found,
  versionsOf,
} from '@workers-intelligence-commons/wica-client'
import {
  messageParts,
  type Resource,
  useAction,
  useAgents,
  useConnection,
  useConversation,
  useEdit,
  useRegenerate,
  useSend,
  useSession,
  useThread,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Message,
  MessageList,
  Skeleton,
  Status,
  Turn as TurnBox,
} from '@workers-intelligence-commons/components'
import {
  answerTo,
  type Mentionable,
  mentionOf,
  type PersonView,
  type SendBody,
} from '@workers-intelligence-commons/wica-client/api'
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  type Choice,
  MessageComposer,
  sentChoice,
  useChoice,
} from '../composer/MessageComposer.tsx'
import { describe } from '../failures.ts'
import { readDisplay } from '../shell/display.ts'
// Without its extension, so that Metro takes `Markdown.native.tsx` on iOS and Android.
import { Markdown } from '../markdown/Markdown'
import { plainText } from '@workers-intelligence-commons/wica-client/said'
import { useNotice } from '../notices.tsx'
import { useHasMessageField } from '../shell/message-field.ts'
import { crabStateOf } from '../rooms/crab-state.ts'
import { LiveCrab } from '../rooms/Avatar.tsx'
import { HouseCrab } from '../rooms/HouseCrab.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Spoken } from '../composer/Passages.tsx'
import { Empty, Help, P } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { Icon } from '@workers-intelligence-commons/icons'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { programOf, senderLabel } from './another.ts'
import { readButtons } from '../buttons/own.ts'
import { MakeButton, RoomButtons } from '../buttons/OwnButtons.tsx'
import { type Attached, give, nameOf, tried } from '../composer/attached.ts'
import { SentFiles } from './SentFiles.tsx'
import { cameOf } from '../voice/came.ts'
import { Listen } from '../voice/Listen.tsx'
import { Talk } from '../voice/Talk.tsx'
import { hush, useVoice } from '../voice/voice.ts'
import { useCame } from './arrival.ts'
import { Awaiting, StopButton } from './Awaiting.tsx'
import type { Led } from './led.ts'
import { FailureSheet, providerOf } from './FailureSheet.tsx'
import { failureWords } from './failure-words.ts'
import { ReplyFooter } from './ReplyFooter.tsx'
import { RequestPointer } from './Pointer.tsx'
import { ReadOnlyRequest, RequestSheet } from './RequestSheet.tsx'
import { callDetails, replyCalls } from './stats.ts'
import { TurnView } from './TurnView.tsx'
import { type Block, type SeatFeed, seatedKey, seatedTurns } from './channel-turns.ts'
import { timesOf, type Turn, turnsOf } from './turns.ts'
import { stoppedWords } from './step-words.ts'
import { conversationView, type Entry, heldBehindRequest, isRequest } from './view.ts'
import { addWords } from '../composer/field.ts'
import { FaceLink } from '../people/Face.tsx'
import { firstNameOf, handleOf, usePeople } from '../people/people.ts'
import { useStanding } from '../people/standing.ts'
import { type Pinnable, useFolds } from './folds.ts'
import { beganAt, EarlierConversations } from './Earlier.tsx'
import { Shore } from './Shore.tsx'
import { usePauseActivity } from './pause.ts'
import { Versions } from './Versions.tsx'
import { reveal, useEndInSight } from './in-sight.ts'
import { pressedByKey } from '../ui/keep-focus.ts'
import { RanBefore } from './RanBefore.tsx'
import { BornWith } from './BornWith.tsx'
import { keepSent, notReadYet, type Sent, sentOf } from './kept.ts'
import { UnsentMessage } from './UnsentMessage.tsx'
import {
  dropUnsent,
  keepUnsent,
  onTaken,
  unsentBy,
  useLeaving,
  useUnsent,
  waitsIn,
} from './unsent.ts'

/**
 * What the house crab holds up in an empty conversation: in a Wicamarade's room, the way to learn
 * what it does, which it explains itself.
 */
export const emptyCard = (wicamarade: string | null): string =>
  wicamarade === null
    ? say('conversation:nothingYetWriteTheFirstMessage')
    : say('conversation:sayHelloBelowAndAskWhat', { wicamarade })

/** Whether a turn holds anything of the Wicamarade's yet. */
const says = (turn: Turn) =>
  turn.running ||
  turn.steps.length + turn.requests.length + turn.answer.length + turn.ends.length > 0

/** What was said just before a request, in the same turn, in plain words; `null` when nothing was. */
function saidBefore(entries: readonly Entry[], request: Entry): string | null {
  const before = entries.slice(0, entries.indexOf(request))
  const said = before.findLast((e) => e.type === 'assistant' || e.type === 'person')
  return said?.type === 'assistant' ? plainText(said.text) : null
}

/** What the person reads while the conversation is not current. */
const STREAM_STATUS = {
  get connecting() {
    return say('conversation:catchingUp')
  },
  get closed() {
    return say('conversation:catchingUp')
  },
  get forbidden() {
    return say('conversation:youMayNoLongerReadThis')
  },
} as const

export function Conversation(props: {
  readonly conversation: ConversationView
  readonly models: Resource<ModelsView>
  /** Who the replies are from, as a screen reader hears it. */
  readonly replier: string
  /** The Wicamarade whose crab stands beside its turns; `null` for a quick question. */
  readonly crab: string | null
  /**
   * Whether the person paused the Wicamarade (ADR 0057): what they write waits until they resume
   * it.
   */
  readonly stopped?: boolean
  readonly onRestart?: () => Promise<unknown>
  readonly placeholder?: string
  /**
   * What the Wicamarades of a channel hold in their own seats (ADR 0057), which the channel's own
   * conversation does not: each turn of a seat is drawn where it happened, under its Wicamarade's
   * crab, as a room draws a turn. `loading`: some seat was not read yet.
   */
  readonly seats?: { readonly feeds: readonly SeatFeed[]; readonly loading: boolean }
  /**
   * Set when Wica would refuse every message and every change of the person here, as for a Viewer:
   * `words` say why in place of the composer, which the room does not draw. A request that waits
   * shows as something to read, for `who` to answer; absent, it is the person's own to answer.
   */
  readonly onlyReads?: { readonly words: string; readonly who?: string }
  /** Whoever answers what waits here, when the person may write and not agree in their place. */
  readonly decides?: string | undefined
  /** The Wicamarades of a channel as a message calls them (ADR 0086); absent anywhere else. */
  readonly called?: readonly Mentionable[]
  /** After the last turn, such as what the others' Wicamarades do now. */
  readonly after?: ReactNode
  /** Right above the field, and right under it. */
  readonly above?: ReactNode
  readonly below?: ReactNode
  /**
   * Set for a conversation that a crab of Wica leads, such as setup: its turns stand under that
   * crab, and it may hold more than what is said.
   */
  readonly led?: Led
  /** Reads `conversation` again, as its owner may have changed what answers in it. */
  readonly reread?: () => Promise<unknown>
}) {
  const t = useWords()

  const id = props.conversation.id
  const client = useWicaClient()
  const notice = useNotice()
  const conversation = useConversation(id)
  const connection = useConnection()
  const send = useSend(id)
  const edit = useEdit(id)
  const regenerate = useRegenerate(id)
  const answer = useAction(client.answer)
  const interrupt = useAction(client.interrupt)
  const resume = useAction(client.resume)
  const showBranch = useAction(client.showBranch)
  const thread = useThread(id)
  const { agents: everyone } = useAgents()
  const people = usePeople()
  const { several, owner, manages } = useStanding(id)
  const senderName = (from: string) =>
    everyone.find((a) => a.id === from)?.name ?? people.met.get(from)?.name ?? null
  /** Who wrote a message, when it is not the person. */
  const writerOf = (entry: Extract<Entry, { type: 'person' }>) => {
    if (entry.by === undefined) return owner
    return entry.by === people.me?.id ? null : people.personOf(entry.by, entry.byName)
  }
  const models = props.models.state === 'ready' ? props.models.value : null
  const keepModel = useAction(client.updateAgent)
  // In a Wicamarade's room, the model picked is the Wicamarade's from then on (ADR 0065).
  const picked = useChoice(
    models,
    { model: props.conversation.model, reasoning: props.conversation.reasoning },
    props.conversation.agent === 'agent' && manages
      ? ({ model, reasoning }) =>
          void keepModel.run(id, { model, reasoning: reasoning ?? 'default' })
      : undefined,
  )
  // Someone who does not manage it leaves the model to who does (ADR 0082).
  const mayChoose = props.crab === null ? props.called === undefined : manages
  const told = props.conversation.answersWith
  const answersWith = told === undefined && !mayChoose ? null : told
  const choice = answersWith === undefined ? picked : { ...picked, model: null, reasoning: null }
  /** The person's message being edited, by its item. */
  const [editing, setEditing] = useState<string | null>(null)
  /** The reply being asked again, by its item. */
  const [again, setAgain] = useState<string | null>(null)
  /** The offered answer being sent. */
  const [saying, setSaying] = useState<string | null>(null)
  const paused = props.stopped === true
  const readsFor = props.onlyReads?.who ?? props.decides
  const readsOnly = props.onlyReads !== undefined
  useHasMessageField(props.onlyReads === undefined)
  const feeds = props.seats?.feeds
  const own = useMemo(
    () => conversationView(conversation.items, conversation.live),
    // Its words are in the language shown, so another language makes them again.
    [conversation.items, conversation.live, t],
  )
  // A channel draws the work of each seat among its own messages.
  const seated = useMemo(
    () => (feeds === undefined ? null : seatedTurns(own, conversation.items, feeds)),
    [own, conversation.items, feeds],
  )
  const view = useMemo(() => {
    // A Wicamarade stopped until it is started again does nothing, whatever its journal ends on.
    const calm = paused ? { ...own, working: false, doing: null, awaited: [] } : own
    // A channel works when a Wicamarade of it does, and waits when one asks the person.
    return seated === null
      ? calm
      : { ...calm, working: seated.working, doing: null, waiting: seated.waiting }
  }, [own, paused, seated])
  // What the Wicamarade just did may have changed how Wica looks, or made a button.
  const { working } = view
  useEffect(() => {
    if (working) return
    void readDisplay(client)
    void readButtons(client)
  }, [working, client])
  const reread = useRef(props.reread)
  reread.current = props.reread
  const isToldModel = answersWith !== undefined
  const worked = useRef(working)
  useEffect(() => {
    if (worked.current && !working && isToldModel) void reread.current?.()
    worked.current = working
  }, [working, isToldModel])
  /** The messages Wica took that the conversation does not hold yet. */
  const [sent, setSent] = useState<readonly Sent[]>(() => sentOf(id))
  const unread = useMemo(
    () => notReadYet(sent, conversation.items, thread.journal, people.me?.id ?? null),
    [sent, conversation.items, thread.journal, people.me],
  )
  useEffect(() => {
    if (!conversation.isLoading) keepSent(id, unread)
  }, [id, unread, conversation.isLoading])
  const session = useSession()
  const writer = session.state === 'ready' ? session.session.personId : null
  const written = useUnsent(writer, id)
  const leaving = useLeaving()
  /** Those the conversation holds, whose answer alone was lost. */
  const arrived = useMemo(() => {
    const held = new Set(
      written.length === 0 ? [] : conversation.items.map((item) => actionOf(item)),
    )
    return written.filter((message) => held.has(message.id))
  }, [written, conversation.items])
  useEffect(() => {
    for (const message of arrived) dropUnsent(message)
  }, [arrived])
  /** What the person wrote here that did not leave this device. */
  const unsent = arrived.length === 0 ? written : written.filter((it) => !arrived.includes(it))
  useEffect(
    () =>
      onTaken((room, message) => {
        if (room === id) setSent((before) => [...before, message])
      }),
    [id],
  )
  /** The turns to draw, each with the seat it is of in a channel. */
  const blocks = useMemo(
    (): readonly Block[] => seated?.blocks ?? turnsOf(view).map((turn) => ({ turn, of: null })),
    [seated, view],
  )
  const turns = useMemo(() => blocks.map((block) => block.turn), [blocks])
  const held = useMemo(() => heldBehindRequest(view.entries), [view.entries])
  const times = useMemo(
    () => seated?.times ?? timesOf(conversation.items, turns),
    [seated, conversation.items, turns],
  )
  const calls = useMemo(() => replyCalls(conversation.items), [conversation.items])
  /** The versions of each message that has several, by the message's item. */
  const versions = useMemo(() => {
    const at = new Map(
      versionsOf(thread.branches, journalOf(thread.journal).rewrites).map((v) => [v.at, v]),
    )
    const found = new Map<string, Found>()
    conversation.items
      .filter((item) => item.kind === 'message' || item.kind === 'agent_message')
      .forEach((item, n) => {
        const of = at.get(n)
        if (of !== undefined) found.set(item.id, of)
      })
    return found
  }, [thread, conversation.items])
  const asleep = useAsleep(conversation.items, props.crab !== null && !paused && !view.working)
  const activity = usePauseActivity(id, paused)

  // Only the entries that appear while the page is open arrive pasted.
  const initial = useRef<Set<string> | null>(null)
  /** What the sheet that waits shows the person, which a sentence of theirs takes along. */
  const sheet = useRef<SendBody['answers'] | null>(null)
  const hears = useCallback((it: SendBody['answers'] | null) => {
    sheet.current = it
  }, [])
  // Someone who came here with the keyboard starts on the question rather than under it.
  const [byKey] = useState(() => props.led !== undefined && pressedByKey())
  const box = useRef<unknown>(null)
  // A channel is read once its seats are too, so that nothing of it arrives after the rest.
  const loading = conversation.isLoading || props.seats?.loading === true
  // What stands under the conversation in setup, such as the providers, is taller than a screen: the
  // crab's last words lead, and what they ask for is under them.
  const under = props.led?.instead != null
  const end = useEndInSight(box, !loading, editing !== null || under)
  useEffect(() => {
    if (loading || !under) return
    const drawn = (box.current as HTMLElement | null)?.querySelectorAll('[data-turn]')
    reveal(drawn?.[drawn.length - 1] ?? null)
  }, [loading, under])
  // In a talk of a few questions, each one comes into view as it is asked, wherever the person was:
  // first the one Wica wrote, over the answers it offers, then each that the crab asks.
  const asked = props.led ? view.entries.findLast(isRequest)?.key : undefined
  const noted = props.led?.note != null
  const offers = props.led !== undefined && !under && view.entries.length === 1
  useEffect(() => {
    if (loading) return
    const drawn = box.current as HTMLElement | null
    const next =
      asked !== undefined
        ? drawn?.querySelector<HTMLElement>(`[data-entry="${asked}"]`)
        : offers
          ? drawn?.querySelector<HTMLElement>('[data-turn]')
          : null
    if (!next) return
    reveal(next)
    // A key pressed on the last answer goes on to the next question: its first control is one Tab
    // away, and nothing is pressed by a key held too long.
    if (!pressedByKey()) return
    next.tabIndex = -1
    next.focus({ preventScroll: true })
    // What is said above the composer takes room from what was in view.
  }, [asked, offers, loading, noted])
  const running = useMemo(
    () =>
      turns.flatMap((turn): Pinnable[] =>
        turn.running
          ? [
              {
                turn: turn.key,
                writing: turn.steps.flatMap((s) =>
                  s.type === 'reasoning' && s.streaming ? [s.key] : [],
                ),
              },
            ]
          : [],
      ),
    [turns],
  )
  const folds = useFolds(box, running)
  useCame(box, {
    here: (journal) => journal === null || !thread.earlier.includes(journal),
    settled: !loading && conversation.status === 'live',
    turns,
    folds,
    // What a Wicamarade says in a channel is drawn in the turn of its seat.
    keysOf: (item) => [item, seatedKey(item)],
  })
  if (initial.current === null && !loading)
    initial.current = new Set(seated?.keys ?? view.entries.map((e) => e.key))
  // The person's own message was pasted when they sent it, before the conversation held it.
  const entering = (entry: Entry) =>
    entry.type !== 'person' && initial.current !== null && !initial.current.has(entry.key)

  const failure =
    send.failure ??
    edit.failure ??
    regenerate.failure ??
    answer.failure ??
    interrupt.failure ??
    resume.failure ??
    showBranch.failure ??
    keepModel.failure
  // A failed action is passing news: the person goes on, and tries again if they want.
  const refused = useRef(props.led?.onRefused)
  refused.current = props.led?.onRefused
  useEffect(() => {
    if (!failure) return
    const tell = () => notice({ text: describe(failure), warn: true })
    if (refused.current === undefined) return tell()
    void refused.current().then((said) => {
      if (!said) tell()
    })
  }, [failure, notice])

  // A room whose messages were never read here still opens while Wica is out of reach: it says so,
  // and keeps its field, which stays the same one once the messages come.
  const away = useRef(false)
  // Read once for the room, not under each answer.
  const { reads } = useVoice({ room: id, organizationId: null })
  useEffect(() => hush, [id])
  away.current = loading && (away.current || connection === 'lost')
  if (loading && !away.current)
    return <Skeleton lines={8} label={t('conversation:loadingTheConversation')} />

  const providerName = providerOf(models, props.conversation.model)
  /** The failure the conversation stopped on, whose sheet holds the cause and what fixes it. */
  const failed = view.resumable ? view.entries.findLast((e) => e.type === 'failure') : undefined

  const answerAgain = (itemId: string) =>
    regenerate.run(itemId, choice.model ?? undefined, choice.reasoning ?? undefined)

  const details = (entry: Entry) => {
    const call = calls.get(entry.key)
    return call ? callDetails(call, models) : undefined
  }

  /** The answers that the crab's last words offer, while nothing answered them yet. */
  const last = conversation.items.at(-1)
  const answers =
    unread.length > 0 || last === undefined ? null : (props.led?.answersTo(last) ?? null)
  const wrote =
    unread.length > 0 || unsent.length > 0 || view.entries.some((e) => e.type === 'person')
  const sendWords = async (text: string, attached: readonly Attached[] = []) => {
    const { model, reasoning } = sentChoice(choice)
    const after = conversation.items.at(-1)?.id ?? null
    const seen = [conversation.items, ...(feeds ?? []).map((feed) => feed.items)].flatMap(
      (items) => items.at(-1)?.id ?? [],
    )
    // Only words wait for the network. In a talk that a crab of Wica leads, they answer the sheet
    // that shows, so they stay in the field.
    const waits =
      writer === null || attached.length > 0 || props.led !== undefined
        ? undefined
        : {
            id: await client.messageId(id, { parts: [{ type: 'text', text }] }),
            person: writer,
            room: id,
            text,
            after,
            branch: thread.journal,
            seen,
            ...(model === undefined ? {} : { model }),
            ...(reasoning === undefined ? {} : { reasoning }),
          }
    if (
      waits !== undefined &&
      (client.connection.status() === 'lost' || waitsIn(waits.person, id)) &&
      keepUnsent(waits)
    ) {
      end.toEnd()
      return { ok: true as const, value: { id: waits.id } }
    }
    const given = await give(client, id, attached)
    if (!given.ok) {
      const { failure: why, file } = given
      notice({
        text:
          why._tag === 'NetworkFailed'
            ? t('composer:filesNeedTheNetwork')
            : attached.length === 1
              ? describe(why)
              : t('composer:thisFileRefused', { file, why: describe(why) }),
        warn: true,
      })
      return given
    }
    const files = given.value
    // Files do not wait: they stay in the field with their words, for the person to send again.
    const parts = messageParts(text, files)
    const named =
      writer === null || files.length === 0
        ? undefined
        : await nameOf(client, id, parts, { after, branch: thread.journal })
    const taken = await send.run(
      text,
      reasoning,
      model,
      sheet.current ?? undefined,
      files,
      waits !== undefined
        ? {
            id: waits.id,
            as: waits.person,
            seen: waits.seen,
            keep: () => keepUnsent({ ...waits, lost: true }),
          }
        : named && writer !== null
          ? {
              id: named.id,
              ...(named.again ? { again: named.again } : {}),
              as: writer,
              seen,
              keep: () => false,
            }
          : undefined,
    )
    if (named !== undefined) tried(id, parts, named, taken)
    if (!taken.ok) return taken
    if (taken.value.waits) {
      end.toEnd()
      return taken
    }
    setSent((before) => [
      ...before,
      { id: taken.value.id, text, after, branch: thread.journal, ...named?.stood, files },
    ])
    end.toEnd()
    return taken
  }

  /** Sends the request of one of the person's buttons. */
  const sendOwn = async (text: string) => {
    const taken = await sendWords(text)
    if (!taken.ok) notice({ text: describe(taken.failure), warn: true })
  }

  /** The question that waits, which a message written below answers in the person's own words. */
  const question =
    readsFor === undefined ? view.entries.findLast((e) => e.type === 'question') : undefined
  /** Whether a request for the person's permission waits here. */
  const asksLeave =
    readsFor === undefined &&
    [...view.entries, ...turns.flatMap((turn) => turn.requests)].some(
      (e) => e.type === 'approval' || (e.type === 'wait' && e.wait.for === 'agreement'),
    )
  /** Why talking out loud cannot go on: nothing said there would be answered (ADR 0106). */
  const cannotTalk = view.waiting
    ? t('composer:asksOnTheScreen', { who: props.replier })
    : paused
      ? t('failures:itIsOnABreakResume')
      : conversation.status === 'forbidden'
        ? t('failures:youMayNotDoThis')
        : null
  const stopEditing = (key: string) => {
    setEditing(null)
    // The focus goes back to the pencil that opened the edit, once it is drawn again.
    requestAnimationFrame(() =>
      (box.current as HTMLElement | null)
        ?.querySelector<HTMLElement>(
          `[data-entry="${key}"] .wic-message-actions [aria-label="${EDIT()}"]`,
        )
        ?.focus({ preventScroll: true }),
    )
  }

  /** Whether the person may change what `turn` began with, and so have it answered again. */
  const mine = (start: Entry | null) =>
    manages || (start?.type === 'person' && writerOf(start) === null)
  /** Quotes `text` in the field, and in a channel calls the Wicamarade that wrote it. */
  const replyTo = (text: string, by?: string): ReactNode => {
    if (readsOnly || props.led !== undefined || text.trim() === '') return null
    const called = props.called?.find((agent) => agent.id === by)
    return (
      <ReplyButton
        onPress={() =>
          addWords(id, answerTo(text, called && mentionOf(called, props.called ?? [])), true)
        }
      />
    )
  }

  const actionsOf = (entry: Entry, start: Entry | null = null): ReactNode =>
    readsOnly ? null : entry.type === 'person' ? (
      <>
        {replyTo(entry.text)}
        {entry.text.trim() !== '' && mine(entry) ? (
          <IconButton icon="pencil-simple" label={EDIT()} onPress={() => setEditing(entry.key)} />
        ) : null}
        {props.led === undefined && entry.text.trim() !== '' && writerOf(entry) === null ? (
          <MakeButton room={id} text={entry.text} />
        ) : null}
      </>
    ) : ((entry.type === 'assistant' && !entry.streaming && calls.has(entry.key)) ||
        entry.type === 'failure') &&
      mine(start) ? (
      <IconButton
        icon="arrow-clockwise"
        label={t('conversation:answerAgain')}
        busy={again === entry.key}
        disabled={regenerate.pending > 0}
        onPress={() => {
          setAgain(entry.key)
          void answerAgain(entry.key).finally(() => setAgain(null))
        }}
      />
    ) : null

  const stop = async () => (await interrupt.run(id)).ok
  /** Stops one Wicamarade of a channel, whatever the others do. */
  const stopSeat = async (seat: string) => (await interrupt.run(seat)).ok

  /** The versions control under a message that has several. */
  const versionsUnder = (entry: Entry): ReactNode => {
    const found = versions.get(entry.key)
    // Showing another version changes the conversation for everyone, so a reader is not offered it.
    return found === undefined || readsOnly || !manages ? null : (
      <Versions
        versions={found}
        // A switch waits until the Wicamarade stops working on the version shown.
        busy={showBranch.pending > 0 || working}
        onShow={(journal) => void showBranch.run(id, journalId(id, journal))}
      />
    )
  }

  /**
   * One entry, in a box the page finds by its key. `midway`: the work goes on after this reply.
   * `of`: the seat of a channel the entry is in, whose Wicamarade it is from.
   */
  const draw = (
    entry: Entry,
    midway: boolean,
    of?: SeatFeed,
    start: Entry | null = null,
  ): ReactNode => {
    const from =
      entry.type === 'person'
        ? writerOf(entry)?.id
        : entry.type === 'agent'
          ? people.met.get(entry.from)?.owner
          : undefined
    if (from !== undefined && people.blocked.has(from))
      return (
        <Empty key={entry.key}>
          {t('conversation:aMessageFromWhomYouBlocked', { name: handleOf(people.personOf(from)) })}
        </Empty>
      )
    if (of === undefined && entry.type === 'person' && editing === entry.key)
      return (
        <EditMessage
          key={entry.key}
          text={entry.text}
          models={props.models}
          initial={choice}
          answersWith={answersWith}
          onCancel={() => stopEditing(entry.key)}
          onSend={async (text, chosen) => {
            const { model, reasoning } = sentChoice(chosen)
            const made = await edit.run(entry.key, text, model, reasoning, entry.files)
            if (!made.ok) throw new Error(describe(made.failure))
            setEditing(null)
          }}
        />
      )
    // A reader reads what stopped it, without the sheet that fixes it.
    if (
      of === undefined &&
      !readsOnly &&
      manages &&
      failed?.type === 'failure' &&
      entry.key === failed.key &&
      !paused
    )
      return (
        <WebView key={entry.key} style={classes('wica-stopped-here')}>
          <FailureSheet
            room={id}
            who={props.replier}
            failure={failed.text}
            models={models}
            model={props.conversation.model}
            organizationId={props.conversation.organizationId}
            busy={resume.pending > 0}
            onResume={() => void resume.run(id)}
          />
        </WebView>
      )
    return (
      <WebView
        key={entry.key}
        dataSet={{ entry: entry.key, ...(isRequest(entry) ? { explain: 'request' } : {}) }}
        style={classes(midway ? 'wica-midway' : '')}
      >
        {(isRequest(entry)
          ? props.led?.sheet?.(entry, saidBefore(view.entries, entry), hears)
          : null) ?? (
          <EntryView
            entry={entry}
            room={id}
            conversationId={of?.seat ?? id}
            replier={of?.name ?? props.replier}
            // In a channel, a reply says whose it is, since its crab alone does not.
            says={of !== undefined}
            provider={providerName}
            senderName={senderName}
            readsFor={readsFor}
            // A step of the work arrives with its row.
            entering={!midway && entering(entry)}
            several={several}
            writer={entry.type === 'person' ? writerOf(entry) : null}
            versions={of === undefined ? versionsUnder(entry) : null}
            actions={
              entry.type === 'assistant' ? (
                <ReplyFooter
                  actions={
                    <>
                      {midway ? null : replyTo(entry.text, of?.agent)}
                      {!reads || midway || entry.text.trim() === '' ? null : (
                        <Listen
                          conversation={of === undefined ? id : seatId(id, of.agent)}
                          item={entry.key}
                        />
                      )}
                      {of === undefined ? actionsOf(entry, start) : null}
                    </>
                  }
                  details={of === undefined ? details(entry) : undefined}
                />
              ) : entry.type === 'agent' ? (
                replyTo(entry.text, entry.from)
              ) : of !== undefined ? null : entry.type === 'person' ? (
                actionsOf(entry)
              ) : entry.type === 'failure' ? (
                <ReplyFooter
                  actions={actionsOf(entry, start)}
                  details={failureWords(entry.text).detail ?? undefined}
                  detailsLabel={t('conversation:whatTheProviderSaid')}
                />
              ) : (
                actionsOf(entry)
              )
            }
          />
        )}
      </WebView>
    )
  }

  return (
    <View ref={box as never} style={styles.conversation}>
      {/* While Wica is out of reach, the line at the top of the page says it once for all. */}
      {conversation.status === 'live' ||
      (connection === 'lost' && conversation.status !== 'forbidden') ? null : (
        <View style={styles.status}>
          <Status kind={conversation.status === 'forbidden' ? 'offline' : 'waiting'}>
            {STREAM_STATUS[conversation.status]}
          </Status>
        </View>
      )}
      <MessageList label={t('conversation:conversation')} follow={false}>
        {away.current ? (
          <Help>{t('conversation:theMessagesOfThisRoomAre')}</Help>
        ) : props.led === undefined &&
          view.entries.length === 0 &&
          unread.length === 0 &&
          unsent.length === 0 &&
          thread.earlier.length === 0 ? (
          <HouseCrab>
            {props.onlyReads === undefined
              ? emptyCard(props.crab === null ? null : props.replier)
              : t('conversation:nothingWasSaidHereYet')}
          </HouseCrab>
        ) : null}
        {thread.earlier.length > 0 ? (
          <EarlierConversations
            journals={thread.earlier}
            currentBegan={beganAt(conversation.items)}
            crab={props.crab}
            replier={props.replier}
            isRoom={(room) => everyone.some((a) => a.id === room)}
            senderName={senderName}
            draw={(entry, journal) => (
              <WebView key={entry.key} dataSet={{ entry: entry.key }}>
                <EntryView
                  room={id}
                  entry={entry}
                  conversationId={journal}
                  replier={props.replier}
                  provider={providerName}
                  senderName={senderName}
                  several={several}
                  writer={entry.type === 'person' ? writerOf(entry) : null}
                  entering={false}
                  actions={null}
                />
              </WebView>
            )}
          />
        ) : null}
        {blocks.map(({ turn, of }, at) => {
          // What goes on or waits is the newest, whichever seat it is in.
          const now = seated === null ? turn.newest : at === blocks.length - 1 || turn.running
          return (
            <Fragment key={turn.key}>
              {turn.start === null ? null : (
                <WebView style={classes(now ? 'wica-now' : 'wica-past')}>
                  {turn.start.type === 'agent' && senderName(turn.start.from) !== null ? (
                    <TurnBox figure={<LiveCrab id={turn.start.from} size={78} />}>
                      {draw(turn.start, false)}
                    </TurnBox>
                  ) : turn.start.type === 'person' &&
                    editing !== turn.start.key &&
                    writerOf(turn.start) !== null ? (
                    <TurnBox figure={<FaceLink person={writerOf(turn.start)!} size={48} />}>
                      {draw(turn.start, false)}
                    </TurnBox>
                  ) : (
                    draw(turn.start, false)
                  )}
                  {held.has(turn.start.key) ? (
                    <WebText role="status" style={classes('wica-not-read')}>
                      {readsFor === undefined
                        ? t('conversation:sentReadsItOnceYouAnswer', { replier: props.replier })
                        : t('conversation:sentReadsItOnceAnswersAbove', {
                            replier: props.replier,
                            readsFor,
                          })}
                    </WebText>
                  ) : null}
                </WebView>
              )}
              {says(turn) ? (
                <WebView
                  dataSet={{ turn: turn.key }}
                  style={classes(
                    `${now ? 'wica-now' : 'wica-past'}${props.led ? ` ${props.led.look}` : ''}`,
                  )}
                >
                  <TurnView
                    {...(props.led
                      ? { figure: props.led.figure, folded: props.led.folds === true }
                      : {})}
                    turn={turn}
                    folds={folds}
                    view={of?.view ?? view}
                    times={times}
                    conversationId={of?.feed.seat ?? id}
                    crab={of?.feed.agent ?? props.crab}
                    {...(of === null ? {} : { named: of.feed.name })}
                    // A Wicamarade on a break or asleep stands at the shore, under the conversation.
                    state={
                      of !== null
                        ? turn.newest
                          ? crabStateOf(of.view, false)
                          : 'rest'
                        : turn.newest && !paused && !asleep
                          ? crabStateOf(view, false)
                          : 'rest'
                    }
                    replier={of?.feed.name ?? props.replier}
                    provider={providerName}
                    draw={(entry, midway) => draw(entry, midway, of?.feed, turn.start)}
                    several={several}
                    entering={entering}
                    isRoom={(room) => everyone.some((a) => a.id === room)}
                    senderName={senderName}
                    readsFor={readsFor}
                    stop={
                      readsOnly ? null : (
                        <StopButton
                          replier={of?.feed.name ?? props.replier}
                          onStop={of === null ? stop : () => stopSeat(of.feed.seat)}
                        />
                      )
                    }
                    awaiting={
                      turn.newest && (of?.view ?? view).awaited.length > 0 ? (
                        <Awaiting
                          conversationId={of?.feed.seat ?? id}
                          replier={of?.feed.name ?? props.replier}
                          awaited={(of?.view ?? view).awaited}
                          onStop={
                            readsOnly
                              ? undefined
                              : of === null
                                ? stop
                                : () => stopSeat(of.feed.seat)
                          }
                        />
                      ) : null
                    }
                  />
                </WebView>
              ) : null}
            </Fragment>
          )
        })}
        {unread.map((message) => (
          <WebView key={message.id} style={classes('wica-now')}>
            <Message from="user" labelHidden entering>
              <SentFiles room={id} parts={message.files ?? []} />
              <Spoken text={message.text} />
            </Message>
            {paused || view.working || view.waiting ? (
              <WebText role="status" style={classes('wica-not-read')}>
                {paused
                  ? t('conversation:sentReadsItOnceYouResume', { replier: props.replier })
                  : view.waiting
                    ? t('conversation:sentReadsItOnceYouAnswer', { replier: props.replier })
                    : t('conversation:sentReadsItRightAfterThis', { replier: props.replier })}
              </WebText>
            ) : null}
          </WebView>
        ))}
        {unsent.map((message) => (
          <UnsentMessage key={message.id} message={message} leaves={leaving.has(message.id)} />
        ))}
        {answers === null ? null : (
          <WebView role="group" aria-label={answers.label} style={classes('wica-answers')}>
            {answers.choices.map((words) => (
              <Button
                key={words}
                label={words}
                variant="ink"
                busy={saying === words}
                disabled={saying !== null && saying !== words}
                onClick={() => {
                  setSaying(words)
                  void sendWords(words).finally(() => setSaying(null))
                }}
              />
            ))}
          </WebView>
        )}
        {props.after}
        {props.led?.instead ?? null}
      </MessageList>
      <RequestPointer
        box={box}
        waiting={view.waiting && readsFor === undefined}
        replier={props.replier}
      />
      {props.crab !== null && (paused || asleep) ? (
        <Shore
          // A new activity is a new break, with its own thought.
          key={paused ? activity : 'asleep'}
          id={props.crab}
          name={props.replier}
          doing={paused ? activity : 'asleep'}
          readsFor={props.onlyReads?.who}
          resumer={props.decides}
          {...(paused && props.onRestart && readsFor === undefined
            ? { onResume: () => void props.onRestart?.() }
            : {})}
        />
      ) : null}
      {props.led?.note ? (
        <WebView style={classes('wica-led-note')}>{props.led.note}</WebView>
      ) : null}
      {props.led?.before && !wrote && !under ? (
        <WebView style={classes('wica-works-for')}>{props.led.before}</WebView>
      ) : null}
      {under ? null : props.onlyReads !== undefined ? (
        <WebView style={classes('wica-composer wica-composer-quiet')}>
          <WebText style={classes('wica-reads')}>{props.onlyReads.words}</WebText>
        </WebView>
      ) : (
        <WebView
          style={classes(
            view.waiting || view.resumable ? 'wica-composer wica-composer-quiet' : 'wica-composer',
          )}
        >
          {props.above}
          <MessageComposer
            models={props.models}
            choice={choice}
            answersWith={answersWith}
            draft={id}
            folds
            attaches={props.led === undefined}
            speaks={{ room: id, organizationId: null }}
            {...(props.crab === null || props.led !== undefined
              ? {}
              : {
                  talk: (
                    <Talk
                      key={id}
                      room={id}
                      who={props.replier}
                      cannot={cannotTalk}
                      onSend={async (text) => {
                        const after = conversation.items.at(-1)?.id ?? null
                        const taken = await sendWords(text)
                        if (!taken.ok) return taken
                        const { id: message } = taken.value
                        const waited = unsentBy(message) !== undefined
                        return { ok: true, value: { id: message, text, after, waited } }
                      }}
                      came={(said) => cameOf(said, id, conversation.items, turns, view)}
                    />
                  ),
                })}
            {...(props.led === undefined
              ? { buttons: <RoomButtons room={id} onSend={sendOwn} /> }
              : {})}
            {...(byKey ? {} : { focus: 'keyboard' as const })}
            {...(question || (asksLeave && props.led?.sheet !== undefined)
              ? { placeholder: t('conversation:orAnswerInYourOwnWords') }
              : asksLeave
                ? // Only a button allows what waits (ADR 0096).
                  { placeholder: t('conversation:orWriteSomethingElse') }
                : answers !== null
                  ? { placeholder: answers.placeholder }
                  : props.placeholder === undefined
                    ? {}
                    : { placeholder: props.placeholder })}
            onSend={async (text, files) => {
              // The composer keeps the text when the promise rejects.
              const inWords = question?.type === 'question' && text.trim() !== ''
              if (inWords) {
                const { callId } = question
                const given = await answer.run(id, { callId, answer: { kind: 'text', text } })
                if (!given.ok) throw new Error(describe(given.failure))
              }
              // An answer is words alone: files that came with it follow in a message.
              if (!inWords || files.length > 0) {
                const taken = await sendWords(inWords ? '' : text, files)
                if (!taken.ok) throw new Error(describe(taken.failure))
              }
              end.toEnd()
            }}
          />
          {props.below}
        </WebView>
      )}
    </View>
  )
}

/**
 * Whether the Wicamarade fell asleep after the silence that ends a conversation (ADR 0057), checked
 * again when that moment comes. `can`: it may fall asleep now, as it does not work and is not on a
 * break.
 */
function useAsleep(items: ReturnType<typeof useConversation>['items'], can: boolean): boolean {
  const at = can ? sleepsAt(items) : null
  const [now, setNow] = useState(() => Date.now())
  const when = at?.getTime() ?? null
  useEffect(() => {
    if (when === null) return
    const wait = when - Date.now()
    if (wait <= 0) return
    // A timer waits at most about 24 days; a longer wait is checked again then.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(wait + 50, 2 ** 31 - 1))
    return () => clearTimeout(timer)
  }, [when])
  return when !== null && Math.max(now, Date.now()) >= when
}

/** The identifier the message of `item` was sent under, which Wica writes on it (ADR 0011). */
const actionOf = (item: Item) =>
  (item.meta?.['wake'] as { readonly actionId?: string } | undefined)?.actionId

/** What the pencil of a message is called. */
const EDIT = () => say('conversation:editThisMessage')

/** The word that quotes a message in the field, to answer it. */
const ReplyButton = (props: { readonly onPress: () => void }) => (
  <WebPressable
    role="button"
    aria-label={say('conversation:replyToThisMessage')}
    onPress={props.onPress}
    style={classes('wica-reply wic-focus')}
  >
    <Icon name="arrow-bend-down-right" size={20} />
    <WebText style={classes('wica-reply-word')}>{say('conversation:reply')}</WebText>
  </WebPressable>
)

/** The composer in place of a message of the person, whose edit rewrites the conversation. */
function EditMessage(props: {
  readonly text: string
  readonly models: Resource<ModelsView>
  readonly initial: Choice
  readonly answersWith: ConversationView['answersWith']
  readonly onCancel: () => void
  readonly onSend: (text: string, choice: Choice) => Promise<void>
}) {
  const t = useWords()

  const models = props.models.state === 'ready' ? props.models.value : null
  const choice = useChoice(models, {
    model: props.initial.model,
    reasoning: props.initial.reasoning,
  })
  const box = useRef<unknown>(null)
  useEffect(() => reveal(box.current), [])
  return (
    <WebView ref={box as never} style={classes('wica-edit')}>
      <Help>{t('conversation:theConversationGoesOnFromYour')}</Help>
      <MessageComposer
        label={t('conversation:editedMessage')}
        models={props.models}
        choice={choice}
        answersWith={props.answersWith}
        defaultValue={props.text}
        sendLabel={t('conversation:sendTheEdit')}
        focus="always"
        onCancel={props.onCancel}
        onSend={(text) => props.onSend(text, choice)}
      />
    </WebView>
  )
}

export function EntryView(props: {
  readonly entry: Entry
  /** The conversation the entry is in. */
  readonly conversationId: string
  /** Who the replies are from, as their label reads. */
  readonly replier: string
  /** The name of the model's provider, such as "Anthropic", for a failure. */
  readonly provider?: string | undefined
  /** The name of another Wicamarade that wrote here, by its conversation; `null` when gone. */
  readonly senderName?: (conversationId: string) => string | null
  readonly entering: boolean
  /** The conversation that holds the files of a message; in a channel, the channel. */
  readonly room: string
  readonly actions: ReactNode
  /** The versions of a message that has several, under it. */
  readonly versions?: ReactNode
  /** Whoever answers what waits, when it is not the person. */
  readonly readsFor?: string | undefined
  /** In a channel, where the crab alone does not tell whose a reply is: the reply says it. */
  readonly says?: boolean
  /** Whether several people act in the room. */
  readonly several?: boolean
  /** Who wrote the message, when it is not the person. */
  readonly writer?: PersonView | null
}) {
  const t = useWords()

  const { entry, entering, actions } = props
  const asks = t('conversation:asksYou2', { replier: props.replier })
  switch (entry.type) {
    case 'person':
      return props.writer ? (
        <>
          <Message
            from="assistant"
            label={firstNameOf(props.writer)}
            entering={entering}
            actions={actions}
          >
            <SentFiles room={props.room} parts={entry.files} />
            <Spoken text={entry.text} />
          </Message>
          {props.versions}
        </>
      ) : (
        <>
          <Message from="user" labelHidden entering={entering} actions={actions}>
            <SentFiles room={props.room} parts={entry.files} />
            <Spoken text={entry.text} />
          </Message>
          {props.versions}
        </>
      )
    case 'agent':
      return (
        <>
          <Message
            from="assistant"
            label={senderLabel(entry.kind, props.senderName?.(entry.from) ?? programOf(entry.from))}
            entering={entering}
            actions={actions}
          >
            <Markdown text={entry.text} />
          </Message>
          {props.versions}
        </>
      )
    case 'assistant':
      return (
        <Message
          from="assistant"
          label={
            props.says === true ? t('conversation:says', { who: props.replier }) : props.replier
          }
          labelHidden={props.says !== true}
          streaming={entry.streaming}
          entering={entering}
          actions={entry.streaming ? null : actions}
        >
          <Markdown text={entry.text} streaming={entry.streaming} />
          {entry.stopped === undefined ? null : (
            <WebView dataSet={{ stopped: 'reply' }}>
              <Empty>
                {stoppedWords(entry.stopped, props.senderName ?? (() => null), props.several)}.
              </Empty>
            </WebView>
          )}
        </Message>
      )
    case 'wake':
      if (entry.birth) return <BornWith words={entry.text} replier={props.replier} />
      return entry.ran === undefined ? (
        <Empty>{entry.text}</Empty>
      ) : (
        <RanBefore calls={entry.ran} replier={props.replier} />
      )
    case 'approval':
    case 'question':
    case 'server-question':
    case 'wait':
      return props.readsFor === undefined ? (
        <RequestSheet conversationId={props.conversationId} from={asks} request={entry} />
      ) : (
        <ReadOnlyRequest replier={props.replier} request={entry} who={props.readsFor} />
      )
    // What the provider wrote stays behind an icon: the reply says it in daily words.
    case 'failure':
      return (
        <Message
          from="assistant"
          label={props.replier}
          labelHidden
          entering={entering}
          actions={actions}
        >
          <P>{failureWords(entry.text, props.provider).text}</P>
        </Message>
      )
    case 'interrupted':
      return (
        <Empty>
          {stoppedWords(entry.stopped, props.senderName ?? (() => null), props.several)}.
        </Empty>
      )
    // These are steps of the work, which the turn draws.
    case 'tool':
    case 'reasoning':
    case 'answered':
    case 'compacted':
      return null
  }
}

const styles = StyleSheet.create({
  conversation: { flex: 1, minHeight: 0 },
  status: {
    flexDirection: 'row',
    gap: space[3],
    minHeight: 32,
    alignItems: 'center',
    paddingHorizontal: space[4],
  },
})
