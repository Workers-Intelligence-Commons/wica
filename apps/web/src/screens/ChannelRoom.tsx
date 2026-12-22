// A channel's room (ADR 0057): the person and several Wicamarades talk there. A message that names
// a Wicamarade is for it, one that names nobody for the host. When the Wicamarades answered each
// other as many times as Wica lets them without the person, a sheet at the top asks the person to
// let them go on, and only the person's button does. The menu changes who is there, the host, the
// name and where the channel stands in the person's list.

import {
  type AgentRow,
  type ConversationView,
  seatId,
} from '@workers-intelligence-commons/wica-client'
import {
  useAgents,
  useChannels,
  useConversation,
  useModels,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Checkbox,
  Dialog,
  Select,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SeatFeed } from '../conversation/channel-turns.ts'
import { Conversation } from '../conversation/Conversation.tsx'
import { describe } from '../failures.ts'
import { navigate, pathOf } from '../navigation.ts'
import { ArrangeRows } from '../rooms/Arrange.tsx'
import { backRoomViews } from '../rooms/BackRoom.tsx'
import { Room } from '../rooms/Room.tsx'
import { Menu, MenuRow, MenuRule } from '../ui/Menu.tsx'
import { Failure, P, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
import { Rename } from '../ui/Rename.tsx'
import { inOrganization } from '../shell/organization.tsx'
import { WebText, WebView } from '../ui/web.ts'
import { HeldSheet, namesIn } from './Held.tsx'
import { DeleteButton } from './Trash.tsx'

export function ChannelRoom(props: { readonly info: ConversationView }) {
  const { info } = props
  const client = useWicaClient()
  const { agents } = useAgents()
  const { channels } = useChannels()
  const row = channels.find((c) => c.id === info.id)
  const models = useModels(info.organizationId ?? undefined)
  const [members, setMembers] = useState(false)
  const name = row?.title ?? info.title
  const inIt = row?.members ?? info.members ?? []
  const host = row?.host ?? info.host ?? null
  const held = row?.held ?? info.held ?? false
  const { readers, ...seats } = useSeatFeeds(info.id, inIt)
  const hostName = host === null ? null : (agents.find((a) => a.id === host)?.name ?? null)
  return (
    <Room
      title={name}
      crab={null}
      icon="users"
      roomId={info.id}
      about={
        <>
          {`With ${namesIn(inIt, agents) || 'nobody yet'}.`}
          {hostName === null ? '' : ` ${hostName} answers what names nobody.`}
        </>
      }
      views={backRoomViews({
        conversationId: info.id,
        agentId: null,
        title: name,
        replier: name,
        place: pathOf({ page: 'conversation', conversationId: info.id }),
      })}
      actions={
        <Menu label={`Actions for ${name}`} tip="down" explain="room-menu">
          {(close) => (
            <>
              <MenuRow
                icon="users"
                label="Who is in it"
                onPress={() => {
                  setMembers(true)
                  close()
                }}
              />
              <Rename
                row
                label="Name of the channel"
                icon="Rename it"
                value={name}
                save={async (value) => {
                  const done = await client.changeChannel(info.id, { name: value })
                  return done.ok ? null : describe(done.failure)
                }}
              />
              <ArrangeRows id={info.id} arranged={row ?? info} close={close} />
              <MenuRule />
              <DeleteButton row close={close} id={info.id} name={name} />
            </>
          )}
        </Menu>
      }
    >
      {readers}
      {held ? <HeldSheet id={info.id} members={inIt} /> : null}
      <Conversation
        conversation={info}
        models={models}
        replier={name}
        crab={null}
        seats={seats}
        placeholder={hostName ? `Write to everyone, or name one` : 'Write to everyone'}
      />
      <Members
        open={members}
        onClose={() => setMembers(false)}
        channel={info.id}
        organizationId={info.organizationId}
        members={inIt}
        host={host}
      />
    </Room>
  )
}

/** Who is in a channel, and its host: the person ticks the Wicamarades and picks one to host. */
function Members(props: {
  readonly open: boolean
  readonly onClose: () => void
  readonly channel: string
  readonly organizationId: string | null
  readonly members: readonly string[]
  readonly host: string | null
}) {
  const client = useWicaClient()
  const { agents } = useAgents()
  const here = agents.filter((a) => inOrganization(a, props.organizationId))
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(props.members))
  const [host, setHost] = useState(props.host ?? '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    if (!props.open) return
    setChosen(new Set(props.members))
    setHost(props.host ?? '')
    setFailure(null)
  }, [props.open, props.members, props.host])
  const save = async () => {
    setBusy(true)
    const done = await client.changeChannel(props.channel, {
      add: [...chosen].filter((id) => !props.members.includes(id)),
      remove: props.members.filter((id) => !chosen.has(id)),
      ...(host !== '' && chosen.has(host) ? { host } : {}),
    })
    setBusy(false)
    if (!done.ok) return setFailure(describe(done.failure))
    props.onClose()
  }
  return (
    <Dialog title="Who is in it" open={props.open} onClose={props.onClose}>
      <Stack>
        <P>A Wicamarade you add reads what was said before it came.</P>
        <MemberBoxes agents={here} chosen={chosen} onChange={setChosen} />
        <Select
          label="Host"
          hint="It answers a message that names nobody."
          value={host}
          onChange={(e) => setHost(e.target.value)}
          options={here
            .filter((a) => chosen.has(a.id))
            .map((a) => ({ value: a.id, label: a.name }))}
        />
        <Failure>{failure}</Failure>
        <Row>
          <Button variant="primary" busy={busy} onClick={() => void save()} label="Save" />
        </Row>
      </Stack>
    </Dialog>
  )
}

function MemberBoxes(props: {
  readonly agents: readonly AgentRow[]
  readonly chosen: ReadonlySet<string>
  readonly onChange: (chosen: ReadonlySet<string>) => void
}) {
  return (
    <WebView role="group" aria-label="Wicamarades">
      {props.agents.map((a) => (
        <Checkbox
          key={a.id}
          label={a.name}
          checked={props.chosen.has(a.id)}
          onChange={(e) => {
            const next = new Set(props.chosen)
            if (e.target.checked) next.add(a.id)
            else next.delete(a.id)
            props.onChange(next)
          }}
        />
      ))}
    </WebView>
  )
}

/** A new channel: its name and the Wicamarades in it; the first one ticked hosts it. */
export function NewChannel(props: {
  readonly open: boolean
  readonly onClose: () => void
  readonly organizationId: string | null
}) {
  const client = useWicaClient()
  const { agents } = useAgents()
  const here = agents.filter((a) => inOrganization(a, props.organizationId))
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
    <Dialog title="New channel" open={props.open} onClose={props.onClose}>
      <Stack>
        <P>
          You and the Wicamarades you pick talk together. Name one in a message to ask it; the first
          one you pick answers the others.
        </P>
        <TextInput
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          required
          {...submitOnEnter(() => void create())}
        />
        {here.length === 0 ? (
          <WebText>Make a Wicamarade first: a channel needs at least one.</WebText>
        ) : (
          <MemberBoxes agents={here} chosen={chosen} onChange={setChosen} />
        )}
        <Failure>{failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={busy}
            disabled={!ready}
            onClick={() => void create()}
            label="Make the channel"
          />
        </Row>
      </Stack>
    </Dialog>
  )
}

/** What one seat of a channel holds, as the channel's screen reads it. */
type Read = {
  readonly items: SeatFeed['items']
  readonly live: SeatFeed['live']
}

/** Reads one seat and says what it holds; `null` while it is not read yet. */
function SeatReader(props: {
  readonly seat: string
  readonly onRead: (seat: string, read: Read | null) => void
}) {
  const { seat, onRead } = props
  const conversation = useConversation(seat)
  // A seat the person may not read holds nothing for them: it is read, empty.
  const ready = !conversation.isLoading || conversation.status === 'forbidden'
  useEffect(() => {
    onRead(seat, ready ? { items: conversation.items, live: conversation.live } : null)
  }, [seat, onRead, ready, conversation.items, conversation.live])
  useEffect(() => () => onRead(seat, null), [seat, onRead])
  return null
}

/**
 * What the Wicamarades of a channel hold in their seats, to draw their work in the channel (ADR
 * 0057); the readers it returns are drawn beside the channel, to read them.
 */
function useSeatFeeds(channel: string, members: readonly string[]) {
  const { agents } = useAgents()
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
  const seats = useMemo(
    () =>
      who
        .split(' ')
        .flatMap((agent) => (agent === '' ? [] : [{ agent, seat: seatId(channel, agent) }])),
    [channel, who],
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
                name: agents.find((a) => a.id === agent)?.name ?? 'A Wicamarade',
                ...held,
              },
            ]
      }),
      loading: seats.some(({ seat }) => !read.has(seat)),
      readers: seats.map(({ seat }) => <SeatReader key={seat} seat={seat} onRead={onRead} />),
    }),
    [seats, read, agents, onRead],
  )
}
