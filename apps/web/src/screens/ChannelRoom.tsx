// A channel's room (ADR 0057): the person and several Wicamarades talk there. A message that names
// a Wicamarade is for it, one that names nobody for the host. When the Wicamarades answered each
// other as many times as Wica lets them without the person, a sheet at the top asks the person to
// let them go on, and only the person's button does. The menu changes who is there, the host, the
// name and where the channel stands in the person's list.

import type { AgentRow, ConversationView } from '@workers-intelligence-commons/wica-client'
import {
  useAction,
  useAgents,
  useChannels,
  useModels,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Checkbox,
  Dialog,
  Select,
  Sheet,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { Conversation } from '../conversation/Conversation.tsx'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { navigate, pathOf } from '../navigation.ts'
import { ArrangeRows } from '../rooms/Arrange.tsx'
import { backRoomViews } from '../rooms/BackRoom.tsx'
import { Room } from '../rooms/Room.tsx'
import { Menu, MenuRow, MenuRule } from '../ui/Menu.tsx'
import { Failure, P, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
import { Rename } from '../ui/Rename.tsx'
import { inOrganization } from '../shell/organization.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { DeleteButton } from './Trash.tsx'

/** The names of `ids`, as the person's list holds them, joined in words. */
export function namesIn(ids: readonly string[], agents: readonly Pick<AgentRow, 'id' | 'name'>[]) {
  const names = ids.map((id) => agents.find((a) => a.id === id)?.name ?? 'a Wicamarade')
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

export function ChannelRoom(props: { readonly info: ConversationView }) {
  const { info } = props
  const client = useWicaClient()
  const notice = useNotice()
  const { agents } = useAgents()
  const { channels } = useChannels()
  const row = channels.find((c) => c.id === info.id)
  const models = useModels(info.organizationId ?? undefined)
  const goOn = useAction(client.letGoOn)
  const [members, setMembers] = useState(false)
  const name = row?.title ?? info.title
  const inIt = row?.members ?? info.members ?? []
  const host = row?.host ?? info.host ?? null
  const held = row?.held ?? info.held ?? false
  useEffect(() => {
    if (goOn.failure) notice({ text: describe(goOn.failure), warn: true })
  }, [goOn.failure, notice])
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
      {held ? (
        <WebView style={classes('wica-held')}>
          <Sheet tone="red" title="They wait">
            <P>
              {`${namesIn(inIt, agents)} answered each other many times without you. Each answer can cost money, so they wait for you.`}
            </P>
            <Row>
              <Button
                variant="primary"
                busy={goOn.pending > 0}
                onClick={() => void goOn.run(info.id)}
                label="Let them go on"
              />
            </Row>
          </Sheet>
        </WebView>
      ) : null}
      <Conversation
        conversation={info}
        models={models}
        replier={name}
        crab={null}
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
