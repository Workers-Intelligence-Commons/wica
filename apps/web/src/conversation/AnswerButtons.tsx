// The four answers to a request for permission, the same wherever one shows (ADR 0096): allow or
// refuse this call, once or from now on. An answer that would not hold is not offered.

import { useWords } from '../language/i18n.ts'
import { Button } from '@workers-intelligence-commons/components'
import type { useBusy } from '../ui/busy.ts'

/** What each lasting answer does; absent where it would not hold for the next call. */
export type Lasting = {
  readonly onAllow?: (() => Promise<unknown>) | undefined
  readonly onRefuse?: (() => Promise<unknown>) | undefined
}

export function AnswerButtons(props: {
  readonly busy: ReturnType<typeof useBusy>
  readonly disabled: boolean
  readonly onAllow: () => Promise<unknown>
  readonly onRefuse: () => Promise<unknown>
  readonly lasting?: Lasting | undefined
  /** What allows the call alone, when another button before them allows it with more. */
  readonly alone?: string | undefined
}) {
  const t = useWords()

  const { busy, disabled, lasting } = props
  // One red button and one ink one: this call alone comes first, and what lasts follows, quiet.
  const answers = [
    {
      key: 'allow',
      label: props.alone ?? t('conversation:allowOnce'),
      look: props.alone === undefined ? 'primary' : 'quiet',
      run: props.onAllow,
    },
    { key: 'deny', label: t('conversation:refuseOnce'), look: undefined, run: props.onRefuse },
    { key: 'always', label: t('conversation:alwaysAllow'), look: 'quiet', run: lasting?.onAllow },
    { key: 'never', label: t('conversation:alwaysRefuse'), look: 'quiet', run: lasting?.onRefuse },
  ] as const
  return answers.map(({ key, label, look, run }) =>
    run === undefined ? null : (
      <Button
        key={key}
        {...(look === undefined ? {} : { variant: look })}
        busy={busy.on(key)}
        disabled={disabled}
        onClick={() => void busy.run(key, run)}
        label={label}
      />
    ),
  )
}
