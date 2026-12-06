// Where the hub notifies the person, and which notifications pass when (ADR 0014): each target
// takes notifications from an urgency up, and quiet hours hold back all but the urgent ones.

import type { NotificationSettings, Urgency } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Checkbox, Select, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Shown, useLoad } from './load.tsx'

type Target = NotificationSettings['targets'][number]

const URGENCIES: readonly Urgency[] = ['low', 'normal', 'high']

const targetLabel = (target: Target) =>
  target.channel === 'email'
    ? `Email to ${target.address}`
    : target.channel === 'ntfy'
      ? `ntfy topic ${target.topic} on ${target.server}`
      : 'Web push to a browser'

export function Notifications() {
  const client = useHubClient()
  const [loaded, reload] = useLoad(client.notificationSettings)
  const [channels] = useLoad(client.notificationChannels)
  return (
    <div className="settings-section">
      <Shown loaded={loaded} label="Loading your notification settings">
        {(settings) => (
          <Shown loaded={channels} label="Loading the hub's channels">
            {(offered) => (
              <Editor
                initial={settings}
                offered={ADDABLE.filter((channel) => offered.channels.includes(channel))}
                onSave={async (next) => {
                  const saved = await client.setNotificationSettings(next)
                  await reload()
                  return saved
                }}
              />
            )}
          </Shown>
        )}
      </Shown>
    </div>
  )
}

/** The channels a target can be added on here; Web Push targets come from the browser. */
const ADDABLE = ['email', 'ntfy'] as const
type Addable = (typeof ADDABLE)[number]

function Editor(props: {
  readonly initial: NotificationSettings
  /** The channels this hub sends on, among those a target can be added on. */
  readonly offered: readonly Addable[]
  readonly onSave: (
    next: NotificationSettings,
  ) => ReturnType<ReturnType<typeof useHubClient>['setNotificationSettings']>
}) {
  const [targets, setTargets] = useState<readonly Target[]>(props.initial.targets)
  const [quiet, setQuiet] = useState(props.initial.quietHours)
  const [channel, setChannel] = useState<Addable | undefined>(props.offered[0])
  const [address, setAddress] = useState('')
  const [server, setServer] = useState('https://ntfy.sh')
  const [minimum, setMinimum] = useState<Urgency>('normal')
  const [status, setStatus] = useState<string | null>(null)

  const add = () => {
    if (channel === undefined) return
    const target: Target =
      channel === 'email'
        ? { channel, address: address.trim(), minimum }
        : { channel, server: server.trim(), topic: address.trim(), minimum }
    setTargets((t) => [...t, target])
    setAddress('')
  }

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        void props
          .onSave({ targets, quietHours: quiet })
          .then((saved) => setStatus(saved.ok ? 'Saved.' : describe(saved.failure)))
      }}
    >
      <h3>Where</h3>
      {targets.length === 0 ? <p className="empty">No target: the hub notifies nobody.</p> : null}
      <ul className="rows">
        {targets.map((target, i) => (
          <li key={i}>
            <span>{targetLabel(target)}</span>
            <span className="aside">from {target.minimum} urgency</span>
            <Button variant="quiet" onClick={() => setTargets((t) => t.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
      {channel === undefined ? (
        <p className="empty">This hub sends notifications on no channel you can add here.</p>
      ) : (
        <fieldset className="inline-form">
          <legend>Add a target</legend>
          <Select
            label="Channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as Addable)}
          >
            {props.offered.map((offered) => (
              <option key={offered} value={offered}>
                {offered === 'email' ? 'Email' : 'ntfy'}
              </option>
            ))}
          </Select>
          {channel === 'ntfy' ? (
            <TextInput
              label="Server"
              type="url"
              value={server}
              onChange={(e) => setServer(e.target.value)}
            />
          ) : null}
          <TextInput
            label={channel === 'email' ? 'Address' : 'Topic'}
            type={channel === 'email' ? 'email' : 'text'}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <Select
            label="From urgency"
            value={minimum}
            onChange={(e) => setMinimum(e.target.value as Urgency)}
          >
            {URGENCIES.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
          <Button disabled={!address.trim()} onClick={add}>
            Add
          </Button>
        </fieldset>
      )}

      <h3>Quiet hours</h3>
      <Checkbox
        label="Hold back notifications at night"
        checked={quiet !== null}
        onChange={(e) =>
          setQuiet(
            e.target.checked
              ? {
                  from: 22,
                  to: 7,
                  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  passes: 'high',
                }
              : null,
          )
        }
      />
      {quiet ? (
        <fieldset className="inline-form">
          <legend>From {quiet.timeZone}</legend>
          <TextInput
            label="From hour"
            type="number"
            min={0}
            max={23}
            value={String(quiet.from)}
            onChange={(e) => setQuiet({ ...quiet, from: Number(e.target.value) })}
          />
          <TextInput
            label="To hour"
            type="number"
            min={0}
            max={23}
            value={String(quiet.to)}
            onChange={(e) => setQuiet({ ...quiet, to: Number(e.target.value) })}
          />
          <Select
            label="Still let through"
            value={quiet.passes}
            onChange={(e) => setQuiet({ ...quiet, passes: e.target.value as Urgency })}
          >
            {URGENCIES.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
        </fieldset>
      ) : null}
      <p className="failure" role="status">
        {status}
      </p>
      <Button type="submit" variant="primary">
        Save
      </Button>
    </form>
  )
}
