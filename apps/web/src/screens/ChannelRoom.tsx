// A channel's room (ADR 0057, 0086): several Wicamarades and several people talk there. An `@` before
// a name wakes that Wicamarade, and a message without one wakes nobody: the names are buttons under
// the field. When the Wicamarades answered each other as many times as Wica lets them without a
// person, a sheet at the top asks to let them go on, and only a person's button does. The wall
// shows who is there, and leads to the window that adds and removes them. A channel that is a
// Wiconseil shows its card in place of its conversation (Wiconseil.tsx).

import { useWords } from '../language/i18n.ts'
import {
  type ClientResult,
  type ConversationView,
  seatId,
} from '@workers-intelligence-commons/wica-client'
import {
  type ChannelNowView,
  type Mentionable,
  mentionedIn,
  mentionOf,
} from '@workers-intelligence-commons/wica-client/api'
import {
  useConversation,
  useJournalItems,
  useModels,
  useResource,
  useThread,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput, Turn, Work } from '@workers-intelligence-commons/components'
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { addWords } from '../composer/field.ts'
import type { SeatFeed } from '../conversation/channel-turns.ts'
import { Conversation } from '../conversation/Conversation.tsx'
import { conversationView } from '../conversation/view.ts'
import { describe } from '../failures.ts'
import { navigate, pathOf } from '../navigation.ts'
import { Face, MateCrab } from '../people/Face.tsx'
import { crabWords } from '../people/mates.ts'
import {
  firstNameOf,
  handleOf,
  useIsGuest,
  useMentionable,
  usePeople,
  useRooms,
} from '../people/people.ts'
import { SharedWall, TheirRows } from '../people/SharedWall.tsx'
import { theirs, useStanding } from '../people/standing.ts'
import { WhoIsIn } from '../people/WhoIsIn.tsx'
import { RoomRows } from '../rooms/Arrange.tsx'
import { backRoomViews } from '../rooms/BackRoom.tsx'
import { adminOf, onlyReadsWords, useOnlyReadsFor } from '../rooms/reads.ts'
import { Errand } from '../rooms/Errand.tsx'
import { Room } from '../rooms/Room.tsx'
import { Menu, MenuRow } from '../ui/Menu.tsx'
import { Failure, P, Stack, submitOnEnter } from '../ui/kit.tsx'
import { Rename } from '../ui/Rename.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { inOrganization } from '../shell/organization.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { WindowFoot } from '../ui/WindowFoot.tsx'
import { HeldForReader, HeldSheet } from './Held.tsx'
import { MemberBoxes } from './MemberBoxes.tsx'
import { DeleteButton } from './Trash.tsx'
import { Wiconseil } from './Wiconseil.tsx'

/** How often the room asks what the Wicamarades of others do, whose work nobody else reads. */
const NOW_MS = 2000

export function ChannelRoom(props: {
  readonly info: ConversationView
  /** Right above the field, such as what a guest is told. */
  readonly above?: ReactNode
}) {
  const t = useWords()

  const { info } = props
  const client = useWicaClient()
  const { channels } = useRooms()
  const people = usePeople()
  const standing = useStanding(info.id)
  const { owner, talks, manages, room } = standing
  const guest = useIsGuest() && owner !== null
  const row = channels.find((c) => c.id === info.id)
  const models = useModels(info.organizationId ?? undefined)
  const reads = useOnlyReadsFor(info.organizationId)
  const [who, setWho] = useState(false)
  const name = row?.title ?? info.title
  const inIt = row?.members ?? info.members ?? []
  const wiconseil = row?.wiconseil ?? info.wiconseil
  const held = owner === null ? (row?.held ?? info.held ?? false) : room?.room?.held === true
  const { readers, untold, ...seats } = useSeatFeeds(info.id, inIt)
  const called = useMentionable(inIt)
  const now = useChannelNow(info.id, untold.length > 0 && room !== undefined)
  const shared = {
    kind: 'channel' as const,
    id: info.id,
    name,
    organizationId: info.organizationId,
  }
  const mayWrite = reads === null && talks
  const present = (room?.people ?? []).filter((id) => !people.blocked.has(id))
  const rename = (
    <Rename
      row
      label={wiconseil === undefined ? t('conversation:nameOfTheChannel') : t('wiconseil:nameOfIt')}
      icon={t('conversation:renameIt')}
      value={name}
      save={async (value) => {
        const done = await client.changeChannel(info.id, { name: value })
        return done.ok ? null : describe(done.failure)
      }}
    />
  )
  const whoRow = (close: () => void) => (
    <MenuRow
      icon="users"
      label={t('conversation:whoIsInIt')}
      onPress={() => {
        setWho(true)
        close()
      }}
    />
  )
  const talk = (
    <Conversation
      conversation={info}
      models={models}
      replier={name}
      crab={null}
      seats={seats}
      called={called}
      placeholder={
        present.length > 0
          ? t('conversation:writeToEveryone')
          : t('conversation:writeToItOrNameOne')
      }
      above={props.above}
      below={
        mayWrite && wiconseil === undefined ? (
          <Names channel={info.id} called={called} people={present} />
        ) : null
      }
      after={
        <>
          {wiconseil === undefined ? (
            <WokeNobody channel={info.id} called={called} mine={owner === null} />
          ) : null}
          <AtWork now={now} among={untold} />
        </>
      }
      {...(reads === null
        ? {
            ...(wiconseil === undefined
              ? {}
              : { onlyReads: { words: t('wiconseil:oneQuestion') } }),
            ...theirs(standing, name, true),
          }
        : { onlyReads: { words: onlyReadsWords(reads.name, name), who: adminOf(reads.name) } })}
    />
  )
  return (
    <Room
      title={name}
      crab={null}
      icon={wiconseil === undefined ? 'users' : 'lightbulb'}
      roomId={info.id}
      alone={props.above !== undefined}
      {...(guest ? { find: false } : { shelf: { changes: mayWrite } })}
      about={<SharedWall shared={shared} members={inIt} onOpen={() => setWho(true)} />}
      {...(guest ? {} : { planned: <Errand room={info.id} channel changes={mayWrite} /> })}
      views={
        guest
          ? []
          : backRoomViews({
              conversationId: info.id,
              agentId: null,
              title: name,
              replier: name,
              place: pathOf({ page: 'conversation', conversationId: info.id }),
              theirs: owner !== null,
            })
      }
      actions={
        reads !== null || guest ? null : (
          <Menu label={t('conversation:actionsFor', { name })} tip="down" explain="room-menu">
            {(close) =>
              owner !== null ? (
                <>
                  {whoRow(close)}
                  {manages ? rename : null}
                  <TheirRows shared={shared} close={close} />
                </>
              ) : (
                <RoomRows
                  id={info.id}
                  arranged={row ?? info}
                  close={close}
                  trash={<DeleteButton row close={close} id={info.id} name={name} />}
                >
                  {whoRow(close)}
                  {manages ? rename : null}
                </RoomRows>
              )
            }
          </Menu>
        )
      }
    >
      {readers}
      {!held || guest ? null : mayWrite ? (
        <HeldSheet id={info.id} members={inIt} />
      ) : (
        <HeldForReader
          members={inIt}
          who={
            reads === null
              ? owner === null
                ? t('conversation:itsOwner')
                : firstNameOf(owner)
              : t('conversation:anAdminOf', { name: reads.name })
          }
        />
      )}
      {wiconseil === undefined ? (
        talk
      ) : (
        <Wiconseil
          info={info}
          wiconseil={wiconseil}
          members={inIt}
          feeds={seats.feeds}
          now={now}
          mayWrite={mayWrite}
          work={talk}
        />
      )}
      <WhoIsIn
        open={who}
        onClose={() => setWho(false)}
        shared={shared}
        members={inIt}
        manages={manages && reads === null}
        fixed={wiconseil !== undefined}
      />
    </Room>
  )
}

/** What the Wicamarades of a channel do now, asked again while the page is in sight. */
function useChannelNow(channel: string, asks: boolean): ChannelNowView | null {
  const read = useResource(
    async (client): ClientResult<ChannelNowView | null> =>
      asks ? client.channelNow(channel) : { ok: true, value: null },
    channel,
    asks ? 'now' : 'quiet',
  )
  const { reload } = read
  useEffect(() => {
    if (!asks) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, NOW_MS)
    return () => clearInterval(timer)
  }, [asks, reload])
  return read.state === 'ready' ? read.value : null
}

/** The Wicamarades of others that answer or wait, whose own work only their person reads. */
function AtWork(props: { readonly now: ChannelNowView | null; readonly among: readonly string[] }) {
  const t = useWords()

  const { met, personOf } = usePeople()
  const { now, among } = props
  if (now === null) return null
  const drawn = (id: string, waits: boolean) => {
    const agent = met.get(id)
    if (agent === undefined || !among.includes(id)) return []
    const owner = personOf(agent.owner)
    const name = crabWords(agent.name, owner)
    return [
      <WebView
        key={id}
        style={classes('wica-others-now')}
        dataSet={{ others: waits ? 'waits' : 'works' }}
      >
        <Turn figure={<MateCrab id={id} size={78} working={!waits} />}>
          {waits ? (
            <WebText role="status" style={classes('wica-not-read')}>
              {t('conversation:waitsForToAnswerIt', { name, owner: firstNameOf(owner) })}
            </WebText>
          ) : (
            <Work
              speaker={agent.name}
              title={t('conversation:isAnswering', { name })}
              running
              open={false}
              onToggle={() => {}}
            />
          )}
        </Turn>
      </WebView>,
    ]
  }
  return (
    <>
      {now.working.flatMap((id) => drawn(id, false))}
      {now.waiting.flatMap((id) => drawn(id, true))}
    </>
  )
}

/** Under a message of the person's that has just gone: that it called nobody. */
function WokeNobody(props: {
  readonly channel: string
  readonly called: readonly Mentionable[]
  /** Whether the channel is the person's, whose words need no name in it. */
  readonly mine: boolean
}) {
  const t = useWords()

  const { items, live, isLoading } = useConversation(props.channel)
  const { me } = usePeople()
  const last = useMemo(() => conversationView(items, live).entries.at(-1), [items, live])
  /** The last message when the page opened, which says nothing of what the person does now. */
  const [first, setFirst] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!isLoading && first === undefined) setFirst(last?.key ?? null)
  }, [isLoading, first, last])
  if (first === undefined || last?.type !== 'person' || last.key === first) return null
  const mine = last.by === undefined ? props.mine : last.by === me?.id
  if (!mine || props.called.length === 0 || mentionedIn(last.text, props.called).length > 0)
    return null
  return (
    <WebText role="status" style={classes('wica-not-read wica-woke-nobody')}>
      {t('conversation:sentToEveryoneNoWicamaradeWakes')}
    </WebText>
  )
}

/** The names of the channel, each a button that puts its `@` in the field. */
function Names(props: {
  readonly channel: string
  readonly called: readonly Mentionable[]
  readonly people: readonly string[]
}) {
  const t = useWords()

  const { channel, called } = props
  const { personOf, me } = usePeople()
  const layout = useLayout()
  const [all, setAll] = useState(false)
  const few = layout === 'phone' ? 6 : 14
  const everyone = props.people.map((id) => personOf(id)).filter(({ username }) => username)
  if (called.length + everyone.length === 0) return null
  return (
    <WebView
      role="group"
      aria-label={t('conversation:nameSomeone')}
      style={classes('wica-chips wica-names')}
    >
      {called.slice(0, all ? undefined : few).map((agent) => {
        const owner = agent.owner === me?.id ? null : personOf(agent.owner)
        return (
          <WebPressable
            key={agent.id}
            role="button"
            aria-label={t('conversation:call', { name: crabWords(agent.name, owner) })}
            onPress={() => addWords(channel, `${mentionOf(agent, called)} `)}
            style={classes('wica-name-chip wic-focus')}
          >
            <MateCrab id={agent.id} size={28} />
            <WebText style={classes('wica-chip-name')}>{agent.name}</WebText>
          </WebPressable>
        )
      })}
      {everyone.slice(0, all ? undefined : Math.max(0, few - called.length)).map((person) => (
        <WebPressable
          key={person.id}
          role="button"
          aria-label={t('conversation:name', { name: person.name })}
          onPress={() => addWords(channel, `${handleOf(person)} `)}
          style={classes('wica-name-chip wic-focus')}
        >
          <Face person={person} size={26} />
          <WebText style={classes('wica-chip-name')}>{firstNameOf(person)}</WebText>
        </WebPressable>
      ))}
      {called.length + everyone.length <= few ? null : (
        <WebPressable
          role="button"
          aria-expanded={all}
          aria-label={all ? t('conversation:showFewerNames') : t('conversation:showEveryName')}
          onPress={() => setAll(!all)}
          style={classes('wica-name-chip wic-focus')}
        >
          <WebText style={classes('wica-chip-name')}>
            {all ? t('conversation:fewer') : `+${called.length + everyone.length - few}`}
          </WebText>
        </WebPressable>
      )}
    </WebView>
  )
}

/** A new channel: its name and the Wicamarades in it. */
export function NewChannel(props: {
  readonly open: boolean
  readonly onClose: () => void
  readonly organizationId: string | null
}) {
  const t = useWords()

  const client = useWicaClient()
  const { agents } = useRooms()
  const { rooms } = usePeople()
  // One the person may only read answers nobody they bring it to.
  const here = agents.filter(
    (a) => inOrganization(a, props.organizationId) && rooms.get(a.id)?.level !== 'see',
  )
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const ready = name.trim() !== '' && chosen.size > 0
  const create = async () => {
    if (busy || !ready) return
    setBusy(true)
    setFailure(null)
    const order = here.filter((a) => chosen.has(a.id)).map((a) => a.id)
    const made = await client.createChannel({ name: name.trim(), agents: order })
    setBusy(false)
    if (!made.ok) return setFailure(describe(made.failure))
    setName('')
    setChosen(new Set())
    props.onClose()
    navigate({ page: 'conversation', conversationId: made.value.id })
  }
  return (
    <Dialog title={t('conversation:newChannel')} open={props.open} onClose={props.onClose}>
      <Stack>
        <P>{t('conversation:youAndTheWicamaradesYouPick')}</P>
        <TextInput
          label={t('conversation:name2')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          required
          {...submitOnEnter(() => void create())}
        />
        {here.length === 0 ? (
          <WebText>{t('conversation:makeAWicamaradeFirstAChannel')}</WebText>
        ) : (
          <MemberBoxes agents={here} chosen={chosen} onChange={setChosen} />
        )}
        <Failure>{failure}</Failure>
        <WindowFoot>
          <Button
            variant="primary"
            busy={busy}
            disabled={!ready}
            onClick={() => void create()}
            label={t('conversation:makeTheChannel')}
          />
        </WindowFoot>
      </Stack>
    </Dialog>
  )
}

/** What one seat of a channel holds, as the channel's screen reads it. */
type Read = {
  readonly items: SeatFeed['items']
  readonly live: SeatFeed['live']
}

/** Reads one seat and says what it holds, once it is read; `null` when the channel leaves it. */
function SeatReader(props: {
  readonly seat: string
  readonly onRead: (seat: string, read: Read | null) => void
}) {
  const { seat, onRead } = props
  const { earlier } = useThread(seat)
  const conversation = useConversation(seat)
  /** What the seat's earlier conversations hold, whose work the channel goes on showing. */
  const [before, setBefore] = useState<ReadonlyMap<string, SeatFeed['items']>>(new Map())
  const onEarlier = useCallback(
    (journal: string, items: SeatFeed['items']) =>
      setBefore((read) => new Map(read).set(journal, items)),
    [],
  )
  const items = useMemo(() => {
    if (earlier.length === 0) return conversation.items
    // A conversation taken up again holds what it took up: each item counts once, where it is now.
    const now = new Set(conversation.items.map((item) => item.id))
    const ended = earlier.flatMap((journal) => before.get(journal) ?? [])
    return [...ended.filter((item) => !now.has(item.id)), ...conversation.items]
  }, [earlier, before, conversation.items])
  // A seat the person may not read holds nothing for them: it is read, empty.
  const ready =
    conversation.status === 'forbidden' ||
    (!conversation.isLoading && earlier.every((journal) => before.has(journal)))
  // While the seat moves to another journal, such as after an edit, the channel keeps what it had.
  useEffect(() => {
    if (ready) onRead(seat, { items, live: conversation.live })
  }, [seat, onRead, ready, items, conversation.live])
  useEffect(() => () => onRead(seat, null), [seat, onRead])
  return earlier.map((journal) => (
    <EarlierReader key={journal} journal={journal} onRead={onEarlier} />
  ))
}

/** Reads one earlier conversation of a seat and says what it holds. */
function EarlierReader(props: {
  readonly journal: string
  readonly onRead: (journal: string, items: SeatFeed['items']) => void
}) {
  const { journal, onRead } = props
  const { items, isLoading } = useJournalItems(journal)
  useEffect(() => {
    if (!isLoading) onRead(journal, items)
  }, [journal, onRead, isLoading, items])
  return null
}

/**
 * What the Wicamarades of a channel hold in their seats, to draw their work in the channel (ADR
 * 0057); the readers it returns are drawn beside the channel, to read them.
 */
function useSeatFeeds(channel: string, members: readonly string[]) {
  const { nameOf } = useRooms()
  const { met, me } = usePeople()
  const [read, setRead] = useState<ReadonlyMap<string, Read | null>>(new Map())
  const onRead = useCallback(
    (seat: string, held: Read | null) =>
      setRead((before) => {
        if (before.get(seat) === held || (held === null && !before.has(seat))) return before
        const next = new Map(before)
        if (held === null) next.delete(seat)
        else next.set(seat, held)
        return next
      }),
    [],
  )
  // The list is as long-lived as the members it holds, not as the array that carries them.
  const who = members.join(' ')
  // What a Wicamarade holds in its seat is for whoever it belongs to, and nobody else reads it.
  const told = members
    .filter((id) => {
      const owner = met.get(id)?.owner
      return owner === undefined || owner === me?.id
    })
    .join(' ')
  const seats = useMemo(
    () =>
      told
        .split(' ')
        .flatMap((agent) => (agent === '' ? [] : [{ agent, seat: seatId(channel, agent) }])),
    [channel, told],
  )
  return useMemo(
    () => ({
      feeds: seats.flatMap(({ agent, seat }): SeatFeed[] => {
        const held = read.get(seat)
        return held === undefined || held === null
          ? []
          : [
              {
                seat,
                agent,
                name: nameOf(agent) ?? 'A Wicamarade',
                ...held,
              },
            ]
      }),
      /** Those whose seat the person may not read, or that did nothing in it yet. */
      untold: who
        .split(' ')
        .filter((agent) => (read.get(seatId(channel, agent))?.items.length ?? 0) === 0),
      loading: seats.some(({ seat }) => !read.has(seat)),
      readers: seats.map(({ seat }) => <SeatReader key={seat} seat={seat} onRead={onRead} />),
    }),
    [channel, who, seats, read, nameOf, onRead],
  )
}
