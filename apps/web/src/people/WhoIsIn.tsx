// Who is in a channel (ADR 0086): the people and the Wicamarades, each added or removed in one press,
// and the way to a link.

import { useAround, useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import type { ClientFailure } from '@workers-intelligence-commons/wica-client'
import { Button, Dialog, Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { useNotice } from '../notices.tsx'
import { inOrganization } from '../shell/organization.tsx'
import { useBusy } from '../ui/busy.ts'
import { Help, Row, Unread } from '../ui/kit.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { Face, MateCrab, NameOf } from './Face.tsx'
import {
  firstNameOf,
  handleOf,
  mayShare,
  useAlone,
  useIsGuest,
  usePeople,
  useRooms,
} from './people.ts'
import { AlreadyIn, Faces, Part, type Shareable, ShareWindow } from './ShareWindow.tsx'

type Props = {
  readonly open: boolean
  readonly onClose: () => void
  readonly shared: Shareable
  readonly members: readonly string[]
  /** Whether the person may change who is there. */
  readonly manages: boolean
  /** Its Wicamarades stay those it began with, as in a Wiconseil (ADR 0107). */
  readonly fixed?: boolean
}

export function WhoIsIn(props: Props) {
  const t = useWords()
  const { shared } = props
  const [sharing, setSharing] = useState(false)
  return (
    <>
      <Dialog
        title={t('people:whoIsIn', { name: shared.name })}
        open={props.open}
        onClose={props.onClose}
      >
        {!props.open ? null : props.manages ? (
          <Changes
            {...props}
            onShare={() => {
              props.onClose()
              setSharing(true)
            }}
          />
        ) : (
          <Present {...props} />
        )}
      </Dialog>
      <ShareWindow shared={shared} open={sharing} onClose={() => setSharing(false)} />
    </>
  )
}

/** The same people and Wicamarades for someone who only looks. */
function Present({ shared, members }: Props) {
  const { rooms, personOf } = usePeople()
  return (
    <WebView style={classes('wica-share')}>
      <WebView role="list" style={classes('wica-members')}>
        {(rooms.get(shared.id)?.people ?? []).map((id) => (
          <WebView key={id} role="listitem" style={classes('wica-member')}>
            <Face person={personOf(id)} size={34} />
            <NameOf person={personOf(id)} />
          </WebView>
        ))}
        {members.map((id) => (
          <Crab key={id} id={id} />
        ))}
      </WebView>
    </WebView>
  )
}

function Crab(props: {
  readonly id: string
  readonly onRemove?: () => void
  readonly busy?: boolean
}) {
  const t = useWords()
  const { met, personOf, me } = usePeople()
  const { nameOf } = useRooms()
  const other = met.get(props.id)
  const owner = other === undefined || other.owner === me?.id ? null : personOf(other.owner)
  const name = nameOf(props.id) ?? t('people:aWicamarade')
  return (
    <WebView role="listitem" style={classes('wica-member')}>
      <MateCrab id={props.id} size={38} />
      <WebView style={classes('wica-member-name')}>
        <WebText style={classes('wica-strong')}>{name}</WebText>
        <WebText style={classes('wica-handle')}>
          {owner === null ? t('people:yours') : t('people:of', { who: handleOf(owner) })}
        </WebText>
      </WebView>
      {props.onRemove === undefined ? null : (
        <Button
          variant="quiet"
          busy={props.busy === true}
          onClick={props.onRemove}
          aria-label={t('people:removeNamed', { name })}
          label={t('people:remove')}
        />
      )}
    </WebView>
  )
}

function Changes(props: Props & { readonly onShare: () => void }) {
  const t = useWords()
  const { shared, members } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  // Without an account, there is nobody to share with either.
  const guest = useIsGuest()
  const alone = useAlone() || guest
  const people = usePeople()
  const { agents } = useRooms()
  const changed = useAround().reload
  const access = useResource((it) => it.access(shared.kind, shared.id), shared.id)
  if (access.state === 'loading') return <Skeleton lines={6} label={t('people:whoLoading')} />
  if (access.state === 'failed')
    return <Unread onRetry={access.reload}>{describe(access.failure)}</Unread>
  const reload = async () => {
    await Promise.all([access.reload(), changed()])
  }
  const run = (
    key: string,
    act: () => Promise<{ ok: true } | { ok: false; failure: ClientFailure }>,
    said: string,
  ) =>
    void busy.run(key, async () => {
      const done = await act()
      notice(done.ok ? { text: said } : { text: describe(done.failure), warn: true })
      await reload()
    })
  const inIt = new Set(
    access.value.access.flatMap((it) =>
      it.link === undefined && it.with.kind === 'person' ? [it.with.id] : [],
    ),
  )
  const owner = people.rooms.get(shared.id)?.owner
  const free = people.contacts.filter(({ id }) => !inIt.has(id) && id !== owner)
  // Whose channel it is may talk to every Wicamarade in it (ADR 0082).
  const host = owner === undefined || owner === people.me?.id ? null : people.personOf(owner)
  const hasIt = (id: string) => {
    const room = people.rooms.get(id)
    return host === null || room?.owner === host.id || room?.people.includes(host.id) === true
  }
  const mayBring = agents.filter(
    (agent) =>
      props.fixed !== true &&
      !members.includes(agent.id) &&
      inOrganization(agent, shared.organizationId) &&
      people.rooms.get(agent.id)?.level !== 'see' &&
      (hasIt(agent.id) || mayShare(people.rooms.get(agent.id))),
  )
  const bring = async (id: string) => {
    if (host !== null && !hasIt(id)) {
      const given = await client.giveAccess('agent', id, {
        with: { kind: 'person', id: host.id },
        level: 'use',
      })
      if (!given.ok) return given
      if (given.value !== undefined) return { ok: true, value: 'asked' } as const
    }
    const added = await client.changeChannel(shared.id, { add: [id] })
    return added.ok ? ({ ok: true, value: 'in' } as const) : added
  }
  return (
    <WebView style={classes('wica-share')}>
      {alone ? null : (
        <Part title={t('people:addPerson')}>
          <Faces
            people={free}
            label={t('people:contactsYours')}
            disabled={busy.any}
            onChoose={(person) =>
              run(
                person.id,
                () =>
                  client.giveAccess(shared.kind, shared.id, {
                    with: { kind: 'person', id: person.id },
                    level: 'use',
                  }),
                t('people:nowIn', { name: firstNameOf(person), room: shared.name }),
              )
            }
          />
          <Help>{t('people:addPersonReads')}</Help>
          <Row>
            <Button variant="ink" onClick={props.onShare} label={t('people:byNameOrLink')} />
          </Row>
        </Part>
      )}
      {mayBring.length === 0 ? null : (
        <Part title={t('people:bring')}>
          <WebView role="group" aria-label={t('people:canBring')} style={classes('wica-chips')}>
            {mayBring.map((agent) => (
              <WebPressable
                key={agent.id}
                role="button"
                aria-label={t('people:bringNamed', { name: agent.name })}
                disabled={busy.any}
                onPress={() =>
                  void busy.run(agent.id, async () => {
                    const done = await bring(agent.id)
                    notice(
                      !done.ok
                        ? { text: describe(done.failure), warn: true }
                        : {
                            text:
                              done.value === 'in'
                                ? t('people:nowIn', { name: agent.name, room: shared.name })
                                : t('people:hasToAccept', {
                                    who: host === null ? t('people:itsOwner') : firstNameOf(host),
                                    name: agent.name,
                                  }),
                          },
                    )
                    await reload()
                  })
                }
                style={classes('wica-name-chip wic-focus')}
              >
                <MateCrab id={agent.id} size={28} />
                <WebText style={classes('wica-chip-name')}>{agent.name}</WebText>
              </WebPressable>
            ))}
          </WebView>
          <Help>
            {alone
              ? t('people:bringAlone')
              : host !== null
                ? t('people:bringToHost', { name: firstNameOf(host) })
                : t('people:bringToYours')}
          </Help>
        </Part>
      )}
      <AlreadyIn shared={shared} access={access.value} reload={reload} />
      {members.length === 0 ? null : (
        <Part title={t('people:wicamaradesIn')}>
          <WebView role="list" style={classes('wica-members')}>
            {members.map((id) => (
              <Crab
                key={id}
                id={id}
                busy={busy.on(id)}
                {...(members.length < 2 || props.fixed === true
                  ? {}
                  : {
                      onRemove: () =>
                        run(
                          id,
                          () => client.changeChannel(shared.id, { remove: [id] }),
                          t('people:noLongerIn', { name: shared.name }),
                        ),
                    })}
              />
            ))}
          </WebView>
        </Part>
      )}
    </WebView>
  )
}
