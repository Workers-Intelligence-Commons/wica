// The page of someone (ADR 0085): what each of the two shares with the other, the channels both are
// in, and the button that shares. It says nothing that the two do not have in common.

import type { ClientFailure } from '@workers-intelligence-commons/wica-client'
import type {
  PersonPageView,
  PersonView,
  SharedRoomView,
  ShareLevel,
} from '@workers-intelligence-commons/wica-client/api'
import { useAround, useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, Select, Skeleton } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { type ReactNode, useState } from 'react'
import { describe } from '../failures.ts'
import { Link, LinkButton } from '../Link.tsx'
import type { Route } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { Blocking } from '../rooms/HouseCrab.tsx'
import { Room } from '../rooms/Room.tsx'
import { useBusy } from '../ui/busy.ts'
import { Help, P, Row, Unread } from '../ui/kit.tsx'
import { Menu, MenuRow, MenuRule } from '../ui/Menu.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { ContactSheet } from './ContactSheet.tsx'
import { Face, MateCrab, Mates, useMates } from './Face.tsx'
import { firstNameOf, mayShare, usePeople, useRooms } from './people.ts'
import { LEVEL_OPTIONS, nobodyWords, type Shareable, ShareWindow } from './ShareWindow.tsx'

/** What unblocking someone gives back. */
const COMES_BACK =
  'what was shared is then to share again. Only what a whole organization or everyone here has comes back by itself.'

export const Title = (props: { readonly children: string }) => (
  <WebText role="heading" aria-level={2} style={classes('wica-people-title')}>
    {props.children}
  </WebText>
)

/** A room without a conversation: a column that scrolls under the wall. */
export const Column = (props: { readonly children: ReactNode }) => (
  <WebView style={classes('wica-people')}>
    <WebView style={classes('wica-people-column')}>{props.children}</WebView>
  </WebView>
)

export function PersonScreen(props: { readonly username: string }) {
  const read = useResource((client) => client.someone(props.username), props.username)
  if (read.state === 'loading') return <Skeleton lines={6} label="Loading this page" />
  if (read.state === 'failed')
    return read.failure._tag === 'NetworkFailed' ? (
      <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
    ) : (
      <Room title={`@${props.username}`} crab={null} icon="user-circle" find={false} views={[]}>
        <Column>
          <Blocking
            title="Nobody to show"
            action={
              <LinkButton look="primary" to={{ page: 'contacts' }} label="Go to your contacts" />
            }
          >
            {nobodyWords(read.failure, props.username)}
          </Blocking>
        </Column>
      </Room>
    )
  return <Someone person={read.value} reload={read.reload} />
}

function Someone(props: {
  readonly person: PersonPageView
  readonly reload: () => Promise<void> | void
}) {
  const { person } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const { me, rooms } = usePeople()
  const { agents, channels } = useRooms()
  const changed = useAround().reload
  const [picking, setPicking] = useState(false)
  const [sharing, setSharing] = useState<Shareable | null>(null)
  const [blocking, setBlocking] = useState(false)
  const name = firstNameOf(person)
  const username = person.username ?? ''
  const mine = me?.id === person.id
  const reload = async () => {
    await Promise.all([props.reload(), changed()])
  }
  const act = async (
    key: string,
    run: () => Promise<{ ok: true } | { ok: false; failure: ClientFailure }>,
    said?: Parameters<typeof notice>[0],
  ) =>
    busy.run(key, async () => {
      const done = await run()
      if (!done.ok) notice({ text: describe(done.failure), warn: true })
      else if (said !== undefined) notice(said)
      await reload()
    })
  const theirs = agents.filter((a) => rooms.get(a.id)?.owner === person.id)
  // What someone else gave them is not the person's to show as theirs.
  const given = agents.filter((a) => rooms.get(a.id)?.gave.includes(person.id))
  const free = agents.filter((a) => {
    const room = rooms.get(a.id)
    return mayShare(room) && room?.owner !== person.id && !room?.people.includes(person.id)
  })
  const common = channels.filter((c) => {
    const room = rooms.get(c.id)
    return room !== undefined && (room.owner === person.id || room.people.includes(person.id))
  })
  return (
    <Room
      title={person.name}
      crab={null}
      figure={(size) => (
        <WebView style={classes('wica-portrait')}>
          <Face person={{ ...person, here: true }} size={size} />
        </WebView>
      )}
      find={false}
      views={[]}
      about={
        <WebView style={classes('wica-in')}>
          <WebText style={classes('wica-handle')}>
            {`@${username}${mine ? ', you' : person.here && !person.blocked ? ', is here now' : ''}`}
          </WebText>
        </WebView>
      }
      actions={
        mine || person.blocked ? null : (
          <Menu label={`Actions for ${name}`} tip="down">
            {(close) => (
              <>
                {person.contact ? (
                  <>
                    <MenuRow
                      icon="x"
                      label="Remove from my contacts"
                      onPress={() => {
                        close()
                        void act('remove', () => client.removeContact(username), {
                          text: `${name} is no longer in your contacts. What you share stays shared.`,
                        })
                      }}
                    />
                    <MenuRule />
                  </>
                ) : null}
                <MenuRow
                  icon="hand-palm"
                  danger
                  label={`Block ${name}`}
                  onPress={() => {
                    close()
                    setBlocking(true)
                  }}
                />
              </>
            )}
          </Menu>
        )
      }
    >
      <Column>
        {mine ? (
          <>
            <P>{`This is your page. People find you by writing @${username}, and see here only what you share with them.`}</P>
            <Row>
              <LinkButton
                look="ink"
                to={{ page: 'settings', place: { group: 'you', section: 'profile' } }}
                label="Change my username"
              />
            </Row>
          </>
        ) : person.blocked ? (
          <>
            <P>{`You blocked ${name}. Neither of you can open the Wicamarades and the channels of the other, and their messages are hidden in the channels you are both in. If you unblock them, ${COMES_BACK}`}</P>
            <Row>
              <Button
                variant="ink"
                busy={busy.any}
                onClick={() => void act('unblock', () => client.unblock(username))}
                label="Unblock"
              />
            </Row>
          </>
        ) : person.asks ? (
          <WebView style={classes('wica-focal')}>
            <ContactSheet person={person} onDone={props.reload} />
          </WebView>
        ) : person.asked ? (
          <>
            <P>{`Your request was sent. ${name} can accept it or not.`}</P>
            <Row>
              <Button
                variant="ink"
                busy={busy.any}
                onClick={() => void act('withdraw', () => client.withdrawContact(username))}
                label="Take it back"
              />
            </Row>
          </>
        ) : person.contact ? (
          <Row>
            <Button variant="primary" onClick={() => setPicking(true)} label="Share a Wicamarade" />
          </Row>
        ) : (
          <>
            <P>{`${name} is not in your contacts. Once they accept, sharing takes one click.`}</P>
            <Row>
              <Button
                variant="primary"
                busy={busy.any}
                onClick={() => void act('ask', () => client.askContact(username))}
                label="Ask to be contacts"
              />
            </Row>
          </>
        )}
        {mine || person.blocked ? null : (
          <>
            <WebView style={classes('wica-both')}>
              <WebView style={classes('wica-one-way')}>
                <Title>{`${name} shares with you`}</Title>
                {theirs.length === 0 ? (
                  <Help>Nothing for now.</Help>
                ) : (
                  <WebView role="list" style={classes('wica-cards')}>
                    {theirs.map((agent, i) => (
                      <Card
                        key={agent.id}
                        id={agent.id}
                        name={agent.name}
                        to={{ page: 'agent', agentId: agent.id }}
                        tilt={i % 2 === 0}
                      >
                        <WebText style={classes('wica-card-foot')}>
                          {canWords(rooms.get(agent.id))}
                        </WebText>
                      </Card>
                    ))}
                  </WebView>
                )}
              </WebView>
              <WebView style={classes('wica-one-way')}>
                <Title>{`You share with ${name}`}</Title>
                {given.length === 0 ? (
                  <Help>Nothing for now.</Help>
                ) : (
                  <WebView role="list" style={classes('wica-cards')}>
                    {given.map((agent, i) => (
                      <Card
                        key={agent.id}
                        id={agent.id}
                        name={agent.name}
                        to={{ page: 'agent', agentId: agent.id }}
                        tilt={i % 2 === 1}
                      >
                        {mayShare(rooms.get(agent.id)) ? (
                          <TheirLevel agent={agent} person={person} />
                        ) : null}
                      </Card>
                    ))}
                  </WebView>
                )}
              </WebView>
            </WebView>
            <Title>Channels you are both in</Title>
            {common.length === 0 ? (
              <Help>None for now.</Help>
            ) : (
              <WebView role="list">
                {common.map((channel) => (
                  <Common key={channel.id} {...channel} />
                ))}
              </WebView>
            )}
          </>
        )}
      </Column>
      <Dialog title={`Share with ${name}`} open={picking} onClose={() => setPicking(false)}>
        <WebView style={classes('wica-share')}>
          {free.length === 0 ? (
            <P>
              {agents.length === 0
                ? 'You have no Wicamarade yet.'
                : `${name} already has every Wicamarade of yours.`}
            </P>
          ) : null}
          <WebView role="group" aria-label="Your Wicamarades" style={classes('wica-chips')}>
            {free.map((agent) => (
              <WebPressable
                key={agent.id}
                role="button"
                aria-label={`Share ${agent.name}`}
                onPress={() => {
                  setPicking(false)
                  setSharing({
                    kind: 'agent',
                    id: agent.id,
                    name: agent.name,
                    organizationId: agent.organizationId,
                    model: agent.model,
                  })
                }}
                style={classes('wica-name-chip wic-focus')}
              >
                <MateCrab id={agent.id} size={32} />
                <WebText style={classes('wica-chip-name')}>{agent.name}</WebText>
              </WebPressable>
            ))}
          </WebView>
        </WebView>
      </Dialog>
      {sharing === null ? null : (
        <ShareWindow shared={sharing} open person={person} onClose={() => setSharing(null)} />
      )}
      <Dialog title={`Block ${name}`} open={blocking} onClose={() => setBlocking(false)}>
        <WebView style={classes('wica-share')}>
          <P>
            {`${name} can no longer write to you, ask to be your contact or open anything of yours, whoever gave it to them, and you lose what is theirs. The links they made to it are deleted, and what they gave others of it ends. Nobody is told. You can unblock them whenever you want: ${COMES_BACK}`}
          </P>
          <Row>
            <Button
              variant="primary"
              busy={busy.any}
              onClick={() =>
                void act('block', () => client.block(username)).then(() => setBlocking(false))
              }
              label={`Block ${name}` as 'Block'}
            />
            <Button variant="quiet" onClick={() => setBlocking(false)} label="Cancel" />
          </Row>
        </WebView>
      </Dialog>
    </Room>
  )
}

const canWords = (room: SharedRoomView | undefined) =>
  room?.level === 'see'
    ? 'You can read it'
    : room?.level === 'manage'
      ? 'You can manage it'
      : 'You can talk to it'

/** A Wicamarade as a card of paper. */
function Card(props: {
  readonly id: string
  readonly name: string
  readonly to: Route
  readonly tilt: boolean
  readonly children: ReactNode
}) {
  return (
    <WebView role="listitem" style={classes(`wica-card${props.tilt ? ' wica-card-tilt' : ''}`)}>
      <Link to={props.to} label={`Open ${props.name}`} classNames="wica-card-open wic-focus">
        <MateCrab id={props.id} size={64} />
        <WebText style={classes('wica-strong')}>{props.name}</WebText>
      </Link>
      {props.children}
    </WebView>
  )
}

/** How far a Wicamarade is shared with someone, changed in one press. */
function TheirLevel(props: {
  readonly agent: { readonly id: string; readonly name: string }
  readonly person: PersonView
}) {
  const { agent, person } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const changed = useAround().reload
  const access = useResource((it) => it.access('agent', agent.id), agent.id)
  if (access.state !== 'ready') return <WebView style={classes('wica-card-foot')} />
  const named = { kind: 'person', id: person.id } as const
  const level = (['manage', 'use', 'see'] as const).find((one) =>
    access.value.access.some(
      (it) => it.with.kind === 'person' && it.with.id === person.id && it.level === one,
    ),
  )
  if (level === undefined) return <WebView style={classes('wica-card-foot')} />
  const set = (next: ShareLevel | null) =>
    busy.run('level', async () => {
      const taken =
        next === null ||
        LEVEL_OPTIONS.findIndex((o) => o.value === next) <
          LEVEL_OPTIONS.findIndex((o) => o.value === level)
          ? await client.takeAccess('agent', agent.id, { with: named })
          : null
      const done =
        taken?.ok === false || next === null
          ? taken
          : await client.giveAccess('agent', agent.id, { with: named, level: next })
      if (done?.ok === false) notice({ text: describe(done.failure), warn: true })
      else if (next === null)
        notice({
          text: `${firstNameOf(person)} can no longer open ${agent.name}.`,
          action: { label: 'Undo', run: () => set(level) },
        })
      await Promise.all([access.reload(), changed()])
    })
  return (
    <Select
      label={`What ${firstNameOf(person)} can do with ${agent.name}`}
      className="wica-bare-field"
      value={level}
      disabled={busy.any}
      onChange={(event) => {
        const next = event.target.value as ShareLevel | 'none'
        void set(next === 'none' ? null : next)
      }}
      options={[...LEVEL_OPTIONS, { value: 'none', label: 'Remove' }]}
    />
  )
}

function Common(props: {
  readonly id: string
  readonly title: string
  readonly members: readonly string[]
}) {
  const mates = useMates(props.id, props.members)
  return (
    <WebView role="listitem">
      <Link to={{ page: 'conversation', conversationId: props.id }} classNames="wica-row wic-focus">
        <Icon name="users" size={20} />
        <WebText style={classes('wica-row-title')}>{props.title}</WebText>
        <Mates mates={mates} />
      </Link>
    </WebView>
  )
}
