// The limits that are not about money (ADR 0080): how often a Wicamarade may wake by itself, and how
// much a visitor without an account may write.

import type { ClientResult, InstanceSettingsView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { say, useWords } from '../../language/i18n.ts'
import { useNotice } from '../../notices.tsx'
import { Failure, Row, Stack, submitOnEnter } from '../../ui/kit.tsx'
import { space } from '../../ui/theme.ts'
import { useChanges } from '../frame.tsx'
import { type InstanceSection, numberOf, saidBy } from './frame.tsx'

export function Limits({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const { limits, offers } = settings
  return (
    <Stack>
      <NumberSetting
        label={t('instance:dailyWakes')}
        hint={t('instance:dailyWakesHint')}
        min={0}
        max={1_000_000}
        value={limits.dailyWakes}
        save={(dailyWakes) => client.setServerLimits({ dailyWakes })}
        reload={reload}
      />
      {offers.several ? (
        <NumberSetting
          label={t('instance:visitorMessages')}
          hint={t('instance:visitorMessagesHint')}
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
  const t = useWords()
  const { min, max } = props
  const notice = useNotice()
  const changes = useChanges(props.reload)
  const [typed, setTyped] = useState(String(props.value))
  useEffect(() => setTyped(String(props.value)), [props.value])
  const save = async () => {
    const number = numberOf(typed)
    if (changes.busy || number === props.value) return
    if (number === null || !Number.isInteger(number) || number < min || number > max)
      return changes.setFailure(t('instance:giveWhole', { min, max }))
    if ((await changes.run(() => props.save(number), saidBy)) !== null)
      notice({ text: say('instance:saved') })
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
          label={t('instance:save')}
        />
        <Failure>{changes.failure}</Failure>
      </Row>
    </Stack>
  )
}
