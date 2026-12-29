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
import { say, useWords } from '../language/i18n.ts'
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
import { levelOptions, LEVELS, nobodyWords, type Shareable, ShareWindow } from './ShareWindow.tsx'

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
  const t = useWords()
  const read = useResource((client) => client.someone(props.username), props.username)
  if (read.state === 'loading') return <Skeleton lines={6} label={t('people:pageLoading')} />
  if (read.state === 'failed')
    return read.failure._tag === 'NetworkFailed' ? (
      <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
    ) : (
      <Room title={`@${props.username}`} crab={null} icon="user-circle" find={false} views={[]}>
        <Column>
          <Blocking
            title={t('people:nobodyToShow')}
            action={
              <LinkButton look="primary" to={{ page: 'contacts' }} label={t('people:toContacts')} />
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
  const t = useWords()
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
            {mine
              ? t('people:handleYou', { handle: `@${username}` })
              : person.here && !person.blocked
                ? t('people:handleHere', { handle: `@${username}` })
                : `@${username}`}
          </WebText>
        </WebView>
      }
      actions={
        mine || person.blocked ? null : (
          <Menu label={t('people:actionsFor', { name })} tip="down">
            {(close) => (
              <>
                {person.contact ? (
                  <>
                    <MenuRow
                      icon="x"
                      label={t('people:contactRemove')}
                      onPress={() => {
                        close()
                        void act('remove', () => client.removeContact(username), {
                          text: t('people:contactRemoved', { name }),
                        })
                      }}
                    />
                    <MenuRule />
                  </>
                ) : null}
                <MenuRow
                  icon="hand-palm"
                  danger
                  label={t('people:blockNamed', { name })}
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
            <P>{t('people:yourPage', { username })}</P>
            <Row>
              <LinkButton
                look="ink"
                to={{ page: 'settings', place: { group: 'you', section: 'profile' } }}
                label={t('people:changeUsername')}
              />
            </Row>
          </>
        ) : person.blocked ? (
          <>
            <P>{t('people:youBlocked', { name })}</P>
            <Row>
              <Button
                variant="ink"
                busy={busy.any}
                onClick={() => void act('unblock', () => client.unblock(username))}
                label={t('people:unblock')}
              />
            </Row>
          </>
        ) : person.asks ? (
          <WebView style={classes('wica-focal')}>
            <ContactSheet person={person} onDone={props.reload} />
          </WebView>
        ) : person.asked ? (
          <>
            <P>{t('people:requestSent', { name })}</P>
            <Row>
              <Button
                variant="ink"
                busy={busy.any}
                onClick={() => void act('withdraw', () => client.withdrawContact(username))}
                label={t('people:takeBack')}
              />
            </Row>
          </>
        ) : person.contact ? (
          <Row>
            <Button
              variant="primary"
              onClick={() => setPicking(true)}
              label={t('people:shareWicamarade')}
            />
          </Row>
        ) : (
          <>
            <P>{t('people:notContact', { name })}</P>
            <Row>
              <Button
                variant="primary"
                busy={busy.any}
                onClick={() => void act('ask', () => client.askContact(username))}
                label={t('people:askToBeContacts')}
              />
            </Row>
          </>
        )}
        {mine || person.blocked ? null : (
          <>
            <WebView style={classes('wica-both')}>
              <WebView style={classes('wica-one-way')}>
                <Title>{t('people:sharesWithYou', { name })}</Title>
                {theirs.length === 0 ? (
                  <Help>{t('people:nothingNow')}</Help>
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
                <Title>{t('people:youShareWith', { name })}</Title>
                {given.length === 0 ? (
                  <Help>{t('people:nothingNow')}</Help>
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
            <Title>{t('people:channelsBoth')}</Title>
            {common.length === 0 ? (
              <Help>{t('people:noneNow')}</Help>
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
      <Dialog
        title={t('people:shareWith', { name })}
        open={picking}
        onClose={() => setPicking(false)}
      >
        <WebView style={classes('wica-share')}>
          {free.length === 0 ? (
            <P>{agents.length === 0 ? t('people:noWicamarade') : t('people:hasEvery', { name })}</P>
          ) : null}
          <WebView
            role="group"
            aria-label={t('people:yourWicamarades')}
            style={classes('wica-chips')}
          >
            {free.map((agent) => (
              <WebPressable
                key={agent.id}
                role="button"
                aria-label={t('people:shareNamed', { name: agent.name })}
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
      <Dialog
        title={t('people:blockNamed', { name })}
        open={blocking}
        onClose={() => setBlocking(false)}
      >
        <WebView style={classes('wica-share')}>
          <P>{t('people:blockExplained', { name })}</P>
          <Row>
            <Button
              variant="primary"
              busy={busy.any}
              onClick={() =>
                void act('block', () => client.block(username)).then(() => setBlocking(false))
              }
              label={t('people:blockNamed', { name })}
            />
            <Button variant="quiet" onClick={() => setBlocking(false)} label={t('common:cancel')} />
          </Row>
        </WebView>
      </Dialog>
    </Room>
  )
}

const canWords = (room: SharedRoomView | undefined) =>
  room?.level === 'see'
    ? say('people:canRead')
    : room?.level === 'manage'
      ? say('people:canManage')
      : say('people:canTalk')

/** A Wicamarade as a card of paper. */
function Card(props: {
  readonly id: string
  readonly name: string
  readonly to: Route
  readonly tilt: boolean
  readonly children: ReactNode
}) {
  const t = useWords()
  return (
    <WebView role="listitem" style={classes(`wica-card${props.tilt ? ' wica-card-tilt' : ''}`)}>
      <Link
        to={props.to}
        label={t('people:openNamed', { name: props.name })}
        classNames="wica-card-open wic-focus"
      >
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
  const t = useWords()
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
        next === null || LEVELS.indexOf(next) < LEVELS.indexOf(level)
          ? await client.takeAccess('agent', agent.id, { with: named })
          : null
      const done =
        taken?.ok === false || next === null
          ? taken
          : await client.giveAccess('agent', agent.id, { with: named, level: next })
      if (done?.ok === false) notice({ text: describe(done.failure), warn: true })
      else if (next === null)
        notice({
          text: t('people:canNoLonger', { name: firstNameOf(person), room: agent.name }),
          action: { label: t('common:undo'), run: () => set(level) },
        })
      await Promise.all([access.reload(), changed()])
    })
  return (
    <Select
      label={t('people:whatCanWith', { name: firstNameOf(person), room: agent.name })}
      className="wica-bare-field"
      value={level}
      disabled={busy.any}
      onChange={(event) => {
        const next = event.target.value as ShareLevel | 'none'
        void set(next === 'none' ? null : next)
      }}
      options={[...levelOptions(), { value: 'none', label: t('people:remove') }]}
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
