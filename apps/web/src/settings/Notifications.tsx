// Where the hub notifies the person, and which notifications pass when (ADR 0014): each target
// takes notifications from an urgency up, and quiet hours hold back all but the urgent ones.

import type { NotificationSettings, Urgency } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Checkbox, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe } from '../failures.ts'
import { Aside, Choice, Empty, Heading, Row, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
import { color, space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { Shown, useLoad } from './load.tsx'

type Target = NotificationSettings['targets'][number]

const URGENCIES = (['low', 'normal', 'high'] as const satisfies readonly Urgency[]).map(
  (urgency) => ({ value: urgency, label: urgency }),
)

const targetLabel = (target: Target) =>
  target.channel === 'email'
    ? `Email to ${target.address}${target.confirmed === false ? ' (waiting: open the link the hub sent there)' : ''}`
    : target.channel === 'ntfy'
      ? `ntfy topic ${target.topic} on ${target.server}`
      : 'Web push to a browser'

export function Notifications() {
  const client = useHubClient()
  const [loaded, reload] = useLoad(client.notificationSettings)
  const [channels] = useLoad(client.notificationChannels)
  return (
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
  const [status, setStatus] = useState<{ saved: boolean; text: string } | null>(null)

  const add = () => {
    if (channel === undefined || !address.trim()) return
    const target: Target =
      channel === 'email'
        ? { channel, address: address.trim(), minimum }
        : { channel, server: server.trim(), topic: address.trim(), minimum }
    setTargets((t) => [...t, target])
    setAddress('')
  }

  return (
    <Stack>
      <Heading level={3}>Where</Heading>
      {targets.length === 0 ? (
        <Empty>No target: the hub notifies nobody.</Empty>
      ) : (
        <Rows>
          {targets.map((target, i) => (
            <RowItem key={i}>
              <WebText style={text.body}>{targetLabel(target)}</WebText>
              <Aside>from {target.minimum} urgency</Aside>
              <Spacer />
              <Button
                variant="quiet"
                onClick={() => setTargets((t) => t.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            </RowItem>
          ))}
        </Rows>
      )}
      {channel === undefined ? (
        <Empty>This hub sends notifications on no channel you can add here.</Empty>
      ) : (
        <WebView role="group" aria-label="Add a target" style={styles.box}>
          <Choice
            label="Channel"
            options={props.offered.map((offered) => ({
              value: offered,
              label: offered === 'email' ? 'Email' : 'ntfy',
            }))}
            value={channel}
            onChange={setChannel}
          />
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
          <Choice label="From urgency" options={URGENCIES} value={minimum} onChange={setMinimum} />
          <Row>
            <Button disabled={!address.trim()} onClick={add}>
              Add the target
            </Button>
          </Row>
        </WebView>
      )}

      <Heading level={3}>Quiet hours</Heading>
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
        <WebView role="group" aria-label={`Quiet hours in ${quiet.timeZone}`} style={styles.box}>
          <Aside>in {quiet.timeZone}</Aside>
          <View style={styles.hours}>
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
          </View>
          <Choice
            label="Still let through"
            options={URGENCIES}
            value={quiet.passes}
            onChange={(passes) => setQuiet({ ...quiet, passes })}
          />
        </WebView>
      ) : null}
      <WebView role="status">
        <WebText style={status?.saved ? text.cue : text.failure}>{status?.text}</WebText>
      </WebView>
      <Row>
        <Button
          variant="primary"
          onClick={() =>
            void props
              .onSave({ targets, quietHours: quiet })
              .then((saved) =>
                setStatus(
                  saved.ok
                    ? { saved: true, text: 'Saved.' }
                    : { saved: false, text: describe(saved.failure) },
                ),
              )
          }
        >
          Save
        </Button>
      </Row>
    </Stack>
  )
}

const styles = StyleSheet.create({
  box: {
    gap: space[3],
    padding: space[4],
    borderWidth: 1,
    borderColor: color.line,
  },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
})
