// The person's browsers that receive notifications (ADR 0077): this one, which asks the browser's
// permission only once they press the button that says what it is for, and the others, each turned
// off in one press.

import type {
  NotificationDevice,
  NotificationSettings,
} from '@workers-intelligence-commons/wica-client'
import { useSession, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Switch } from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useState } from 'react'
import { say, useWords } from '../language/i18n.ts'
import { application } from '../application.ts'
import { dates } from '../language/format.ts'
import {
  type Ability,
  abilityHere,
  endHere,
  endpointHere,
  type TurnedOn,
  turnOn,
} from '../notifications/device.ts'
import { Aside, Failure, Heading, P, Row, RowItem, Rows, RowWords, Spacer } from '../ui/kit.tsx'
import { WebView } from '../ui/web.ts'
import { failureText, useChanges } from './frame.tsx'

/** Why this browser gives no notification, and what to do about it. */
const CANNOT: Record<Exclude<Ability, 'possible'>, string> = {
  get insecure() {
    return say('settings:insecure')
  },
  get 'apple-phone'() {
    return say('settings:applePhone')
  },
  get unsupported() {
    return say('settings:unsupported')
  },
  get unconnected() {
    return say('settings:unconnected')
  },
  get refused() {
    return say('settings:blocked')
  },
}

/** The day a device was added, such as "3 December". */
const dayOfYear = dates({ day: 'numeric', month: 'long' })

const problemOf = (outcome: TurnedOn): string | null => {
  switch (outcome.state) {
    case 'unanswered':
      return say('settings:unanswered')
    case 'unreached':
      return say('settings:unreached')
    case 'failed':
      return failureText(outcome.failure)
    default:
      return null
  }
}

/** Follows what this browser allows and the address it receives at, as the person changes them. */
function useHere() {
  const [here, setHere] = useState<{ able: Ability; endpoint: string | null } | null>(null)
  const read = useCallback(async () => {
    const endpoint = await endpointHere()
    setHere({ able: await abilityHere(), endpoint })
  }, [])
  useEffect(() => {
    let gone = false
    let status: PermissionStatus | undefined
    const look = () => void read()
    look()
    document.addEventListener('visibilitychange', look)
    void navigator.permissions
      ?.query({ name: 'notifications' })
      .then((found) => {
        if (gone) return
        status = found
        status.addEventListener('change', look)
      })
      .catch(() => undefined)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', look)
      status?.removeEventListener('change', look)
    }
  }, [read])
  return { here, read }
}

export function Devices(props: {
  readonly current: NotificationSettings
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const session = useSession()
  const { here, read } = useHere()
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const changes = useChanges(props.reload)
  const devices = props.current.targets.filter((it) => 'endpoint' in it)
  const person =
    session.state === 'ready' && session.session.kind === 'person' ? session.session.personId : null
  const mine = devices.find(({ endpoint }) => endpoint === here?.endpoint)

  const start = async () => {
    if (person === null || asking) return
    setAsking(true)
    setProblem(null)
    const outcome = await turnOn(client, person)
    setProblem(problemOf(outcome))
    await props.reload()
    await read()
    setAsking(false)
  }
  const remove = (device: NotificationDevice) =>
    changes.run(
      async () => {
        const removed = await client.removeNotificationDevice(device.endpoint)
        if (removed.ok && device === mine) {
          // The application remembers it, or it would add itself back.
          if (application() === null) await endHere(null)
          await read()
        }
        return removed
      },
      () => null,
      device.endpoint,
    )
  return (
    <>
      <Heading level={3}>{t('settings:yourDevices')}</Heading>
      {here === null ? null : here.able !== 'possible' ? (
        <WebView role="status">
          <P>{CANNOT[here.able]}</P>
        </WebView>
      ) : mine === undefined ? (
        <>
          <P>
            {t('settings:notifyWhy')}
            {application() === null ? ` ${t('settings:browserAsks')}` : ''}
          </P>
          <Row>
            <Button
              variant="primary"
              busy={asking}
              onClick={() => void start()}
              label={t('settings:notifyHere')}
            />
          </Row>
        </>
      ) : null}
      <Failure>{problem}</Failure>
      {devices.length === 0 ? null : (
        <Rows>
          {devices.map((device) => (
            <RowItem key={device.endpoint} named={device.name}>
              <RowWords>
                <Switch
                  label={device.name}
                  checked={!device.off}
                  disabled={changes.on(device.endpoint)}
                  onChange={(e) => {
                    const on = e.target.checked
                    void changes.run(
                      () => client.turnNotificationDevice(device.endpoint, on),
                      () => null,
                      device.endpoint,
                    )
                  }}
                />
                <Aside>
                  {device === mine
                    ? t('settings:thisDevice')
                    : t('settings:addedOn', { date: dayOfYear(new Date(device.addedAt)) })}
                </Aside>
              </RowWords>
              <Spacer />
              {device.off ? (
                <Button
                  variant="quiet"
                  onClick={() => void remove(device)}
                  label={t('settings:remove')}
                  aria-label={t('settings:removePlace', { name: device.name })}
                />
              ) : null}
            </RowItem>
          ))}
        </Rows>
      )}
      <Failure>{changes.failure}</Failure>
    </>
  )
}
