// The limits that are not about money (ADR 0080): how often a Wicamarade may wake by itself, and how
// much a visitor without an account may write.

import type { ClientResult, InstanceSettingsView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { useNotice } from '../../notices.tsx'
import { Failure, Row, Stack, submitOnEnter } from '../../ui/kit.tsx'
import { space } from '../../ui/theme.ts'
import { useChanges } from '../frame.tsx'
import { type InstanceSection, numberOf, saidBy } from './frame.tsx'

export function Limits({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  const { limits, offers } = settings
  return (
    <Stack>
      <NumberSetting
        label="Times a Wicamarade may wake a day"
        hint="It wakes by itself for what it planned or watches for. Past this number it waits until the next day, unless it has a limit of its own."
        min={0}
        max={1_000_000}
        value={limits.dailyWakes}
        save={(dailyWakes) => client.setServerLimits({ dailyWakes })}
        reload={reload}
      />
      {offers.several ? (
        <NumberSetting
          label="Messages a visitor may send a day"
          hint="A visitor writes without an account. With 0, only people with an account write."
          min={0}
          max={1_000_000}
          value={limits.guestDailyMessages}
          save={(guestDailyMessages) => client.setServerLimits({ guestDailyMessages })}
          reload={reload}
        />
      ) : null}
    </Stack>
  )
}

/** One number with its own button, which shows only once the number is another one. */
export function NumberSetting(props: {
  readonly label: string
  readonly hint: string
  readonly min: number
  readonly max: number
  readonly value: number
  readonly save: (value: number) => ClientResult<InstanceSettingsView>
  readonly reload: () => Promise<void>
}) {
  const { min, max } = props
  const notice = useNotice()
  const changes = useChanges(props.reload)
  const [typed, setTyped] = useState(String(props.value))
  useEffect(() => setTyped(String(props.value)), [props.value])
  const save = async () => {
    const number = numberOf(typed)
    if (changes.busy || number === props.value) return
    if (number === null || !Number.isInteger(number) || number < min || number > max)
      return changes.setFailure(`Give a whole number from ${min} to ${max}.`)
    if ((await changes.run(() => props.save(number), saidBy)) !== null) notice({ text: 'Saved.' })
  }
  return (
    <Stack gap={space[2]}>
      <TextInput
        label={props.label}
        hint={props.hint}
        type="number"
        min={min}
        max={max}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        {...submitOnEnter(() => void save())}
      />
      <Row gap={space[2]}>
        <Button
          busy={changes.busy}
          disabled={typed.trim() === String(props.value)}
          onClick={() => void save()}
          label="Save"
        />
        <Failure>{changes.failure}</Failure>
      </Row>
    </Stack>
  )
}
