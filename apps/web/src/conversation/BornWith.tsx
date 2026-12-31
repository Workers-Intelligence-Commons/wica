// What a new Wicamarade was made with, in one closed line at the start of its room: the note is
// written for the Wicamarade, and the person opens it when they want to read it (the wica-interface
// skill, "Shown or hidden").

import { StepText, Work } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { Empty } from '../ui/kit.tsx'

export function BornWith(props: { readonly words: string; readonly replier: string }) {
  const t = useWords()
  const [open, setOpen] = useState(false)
  return (
    <Work
      speaker={props.replier}
      title={t('conversation:knewFromTheStart')}
      open={open}
      onToggle={() => setOpen(!open)}
    >
      <StepText>
        <Empty>{props.words}</Empty>
      </StepText>
    </Work>
  )
}
