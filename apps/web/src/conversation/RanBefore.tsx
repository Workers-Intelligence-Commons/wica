// What ran before the person changed the conversation, in one closed line that opens onto the same
// steps a turn draws, in their sentences (the wica-interface skill, "Shown or hidden"): none of the
// calls' details shows unless the person opens its step.

import { useWords } from '../language/i18n.ts'
import { StepText, Work } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { useState } from 'react'
import { Empty } from '../ui/kit.tsx'
import type { RanCall } from './ran.ts'
import { didWords, stepIcon, stepTitle } from './step-words.ts'

export function RanBefore(props: { readonly calls: readonly RanCall[]; readonly replier: string }) {
  const t = useWords()

  const [open, setOpen] = useState(false)
  const done = props.calls.filter((call) => call.state !== 'error').map((call) => call.tool)
  const failed = props.calls.length - done.length
  return (
    <Work
      speaker={props.replier}
      title={t('conversation:beforeYourChangeThisStaysDone')}
      summary={didWords(done, 0) || undefined}
      alert={failed === 0 ? undefined : t('steps:failed', { count: failed })}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      {props.calls.map((call, i) => (
        <StepText key={i}>
          <Icon name={stepIcon(call.tool)} size={20} />
          <Empty>{stepTitle({ ...call, input: call.input })}</Empty>
        </StepText>
      ))}
    </Work>
  )
}
