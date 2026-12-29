// Where Wica tells the person that an agent needs them or has news (ADR 0007, 0077), which
// notifications pass to each place, and the quiet hours that hold the rest back.

import type { NotificationSettings, Urgency } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Switch, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { say, useWords } from '../language/i18n.ts'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  Help,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { Devices } from './Devices.tsx'
import { Confirm, Description, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'

type Target = NotificationSettings['targets'][number]
type Channel = Target['channel']

/** Which notifications pass, by the least urgency that passes. */
const PASSES: Record<Urgency, string> = {
  get low() {
    return say('settings:passesAll')
  },
  get normal() {
    return say('settings:passesNormal')
  },
  get high() {
    return say('settings:passesUrgent')
  },
}

const placeText = (target: Target) =>
  target.channel === 'email'
    ? say('settings:emailTo', { address: target.address })
    : target.channel === 'ntfy'
      ? say('settings:ntfyTo', { topic: target.topic, server: target.server })
      : target.name

/** What Wica said when the person opened the link sent to an address, from the page's address. */
function confirmation(search: string): string | null {
  const query = new URLSearchParams(search)
  const confirmed = query.get('confirmed')
  if (confirmed !== null) return say('settings:placeConfirmed', { address: confirmed })
  return query.has('error') ? say('settings:placeExpired') : null
}

/** Minutes after midnight as "22:00", and back; `null` for a text that is no time. */
const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const minutesOf = (value: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})$/u.exec(value.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null
}

export function Notifications() {
  const t = useWords()
  const settings = useResource((c) => c.notificationSettings())
  const channels = useResource((c) => c.notificationChannels())
  const outcome = confirmation(typeof location === 'undefined' ? '' : location.search)
  return (
    <Stack>
      <Description>{t('settings:notificationsExplained')}</Description>
      {outcome ? (
        <WebView role="status">
          <P>{outcome}</P>
        </WebView>
      ) : null}
      <Loaded resource={settings} label={t('settings:notificationsLoading')}>
        {(current) => (
          <Loaded resource={channels} label={t('settings:notificationsLoading')}>
            {({ channels: offered }) => (
              <Editor current={current} offered={offered} reload={settings.reload} />
            )}
          </Loaded>
        )}
      </Loaded>
    </Stack>
  )
}

/** The channels a place can be added on here; a browser adds itself (Devices.tsx). */
const ADDABLE: readonly Channel[] = ['email', 'ntfy']

export function Editor(props: {
  readonly current: NotificationSettings
  readonly offered: readonly Channel[]
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const { current } = props
  const save = (next: NotificationSettings) => client.setNotificationSettings(next)
  const remove = useConfirm(
    (gone: Target) => save({ ...current, targets: current.targets.filter((it) => it !== gone) }),
    props.reload,
  )
  const addable = ADDABLE.filter((channel) => props.offered.includes(channel))
  // A Wica that sends no notification has nothing to set here, so it says that once.
  if (props.offered.length === 0 && current.targets.length === 0)
    return <P>{t('settings:sendsNone')}</P>
  const elsewhere = current.targets.filter(
    ({ channel }) => channel !== 'web-push' && channel !== 'computer',
  )
  return (
    <>
      {props.offered.includes('web-push') ? (
        <Devices current={current} reload={props.reload} />
      ) : null}
      {props.offered.includes('web-push') && (elsewhere.length > 0 || addable.length > 0) ? (
        <Heading level={3}>{t('settings:otherPlaces')}</Heading>
      ) : null}
      {elsewhere.length === 0 ? (
        props.offered.includes('web-push') ? null : (
          <Empty>{t('settings:noneYet')}</Empty>
        )
      ) : (
        <Rows>
          {elsewhere.map((target) => (
            <RowItem key={placeText(target)}>
              <View style={styles.place}>
                <WebText style={text.cue}>{placeText(target)}</WebText>
                <Aside>{PASSES[target.minimum]}</Aside>
                {target.channel === 'email' && target.confirmed === false ? (
                  <Help>{t('settings:placeWaits', { address: target.address })}</Help>
                ) : null}
              </View>
              <Spacer />
              <Button
                variant="quiet"
                onClick={() => remove.ask(target)}
                label={t('settings:remove')}
                aria-label={t('settings:removePlace', { name: placeText(target) })}
              />
            </RowItem>
          ))}
        </Rows>
      )}
      <Confirm
        {...remove.props}
        title={t('settings:removeAPlace')}
        question={t('settings:removePlaceAsk', {
          name: remove.asked === null ? '' : placeText(remove.asked),
        })}
      />
      {props.offered.length === 0 ? (
        <P>{t('settings:sendsNone')}</P>
      ) : addable.length > 0 ? (
        <AddPlace current={current} channels={addable} reload={props.reload} />
      ) : null}
      <Test current={current} reload={props.reload} />
      <QuietHours current={current} reload={props.reload} />
    </>
  )
}

/** Sends the person one notification everywhere, and says which places took it. */
function Test(props: {
  readonly current: NotificationSettings
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const [said, setSaid] = useState<string | null>(null)
  const changes = useChanges(props.reload)
  const { targets } = props.current
  const receives = targets.some((it) =>
    'endpoint' in it ? !it.off : it.channel === 'ntfy' || it.confirmed !== false,
  )
  if (!receives) return null
  const send = async () => {
    setSaid(null)
    const done = await changes.run(() => client.testNotifications())
    if (done === null) return
    const named = ({ channel, place }: (typeof done.tested)[number]) => {
      const target = targets.find((it) =>
        'endpoint' in it
          ? it.endpoint === place
          : it.channel === channel && (it.channel !== 'email' || it.address === place),
      )
      return target === undefined ? place : placeText(target)
    }
    const names = (taken: boolean) => done.tested.filter((it) => it.taken === taken).map(named)
    const [sent, missed] = [names(true), names(false)]
    setSaid(
      [
        ...(sent.length > 0 ? [t('settings:testSent', { places: sent.join(', ') })] : []),
        ...(missed.length > 0 ? [t('settings:testMissed', { places: missed.join(', ') })] : []),
      ].join(' '),
    )
  }
  return (
    <>
      <Row>
        <Button busy={changes.busy} onClick={() => void send()} label={t('settings:sendTest')} />
      </Row>
      <WebView role="status">{said === null ? null : <P>{said}</P>}</WebView>
      <Failure>{changes.failure}</Failure>
    </>
  )
}

function AddPlace(props: {
  readonly current: NotificationSettings
  readonly channels: readonly Channel[]
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const [open, setOpen] = useState(false)
  const [channel, setChannel] = useState<Channel>(props.channels[0] ?? 'email')
  const [address, setAddress] = useState('')
  const [server, setServer] = useState('https://ntfy.sh')
  const [topic, setTopic] = useState('')
  const [minimum, setMinimum] = useState<Urgency>('normal')
  const changes = useChanges(props.reload)
  if (!open)
    return (
      <Row>
        <Button onClick={() => setOpen(true)} label={t('settings:addPlace')} />
      </Row>
    )
  const add = async () => {
    if (changes.busy) return
    const target: Target | null =
      channel === 'email'
        ? address.trim() === ''
          ? null
          : { channel, address: address.trim(), minimum }
        : channel === 'ntfy'
          ? topic.trim() === '' || server.trim() === ''
            ? null
            : { channel, server: server.trim(), topic: topic.trim(), minimum }
          : null
    if (target === null) return
    const done = await changes.run(() =>
      client.setNotificationSettings({
        ...props.current,
        targets: [...props.current.targets, target],
      }),
    )
    if (done === null) return
    setAddress('')
    setTopic('')
    setOpen(false)
  }
  return (
    <Panel label={t('settings:addPlace')}>
      <Heading level={3}>{t('settings:addPlace')}</Heading>
      <Choice
        label={t('settings:where')}
        options={props.channels.map((c) => ({
          value: c,
          label: c === 'email' ? t('settings:channelEmail') : 'ntfy',
        }))}
        value={channel}
        onChange={setChannel}
      />
      {channel === 'email' ? (
        <TextInput
          label={t('settings:emailAddress')}
          type="email"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
      ) : (
        <>
          <TextInput
            label={t('settings:server')}
            type="url"
            value={server}
            onChange={(e) => setServer(e.target.value)}
          />
          <TextInput
            label={t('settings:topic')}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
        </>
      )}
      <Choice
        label={t('settings:which')}
        options={(['low', 'normal', 'high'] as const).map((u) => ({ value: u, label: PASSES[u] }))}
        value={minimum}
        onChange={setMinimum}
      />
      <Failure>{changes.failure}</Failure>
      <Row gap={space[2]}>
        <Button
          variant="primary"
          busy={changes.busy}
          onClick={() => void add()}
          label={t('settings:add')}
        />
        <Button variant="quiet" onClick={() => setOpen(false)} label={t('common:cancel')} />
      </Row>
    </Panel>
  )
}

function QuietHours(props: {
  readonly current: NotificationSettings
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const quiet = props.current.quietHours
  const [on, setOn] = useState(quiet !== null)
  const [from, setFrom] = useState(clock(quiet?.from ?? 22 * 60))
  const [to, setTo] = useState(clock(quiet?.to ?? 7 * 60))
  const [passes, setPasses] = useState<Urgency | 'nothing'>(quiet?.passes ?? 'high')
  const [saved, setSaved] = useState(false)
  const changes = useChanges(props.reload)
  const save = async () => {
    setSaved(false)
    const start = minutesOf(from)
    const end = minutesOf(to)
    if (on && (start === null || end === null)) return changes.setFailure(t('settings:hourWrong'))
    const done = await changes.run(() =>
      client.setNotificationSettings({
        ...props.current,
        quietHours:
          on && start !== null && end !== null
            ? {
                from: start,
                to: end,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                passes,
              }
            : null,
      }),
    )
    setSaved(done !== null)
  }
  return (
    <>
      <Heading level={3}>{t('settings:quietHours')}</Heading>
      <Switch
        label={t('settings:holdBack')}
        checked={on}
        onChange={(e) => setOn(e.target.checked)}
      />
      {on ? (
        <>
          <View style={styles.hours}>
            <TextInput
              label={t('settings:from')}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <TextInput
              label={t('settings:to')}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </View>
          <Choice
            label={t('settings:letThrough')}
            options={[
              { value: 'nothing' as const, label: t('settings:passesNothing') },
              { value: 'high' as const, label: t('settings:passesUrgent') },
              { value: 'normal' as const, label: t('settings:passesNormal') },
            ]}
            value={passes}
            onChange={setPasses}
          />
        </>
      ) : null}
      <Failure>{changes.failure}</Failure>
      <WebView role="status">{saved ? <Aside>{t('settings:saved')}</Aside> : null}</WebView>
      <Row>
        <Button busy={changes.busy} onClick={() => void save()} label={t('settings:save')} />
      </Row>
    </>
  )
}

const styles = StyleSheet.create({
  place: { flexShrink: 1, gap: space[1] },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
})
