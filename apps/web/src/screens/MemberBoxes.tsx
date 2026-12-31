// The Wicamarades the person picks for a channel, a folder or a Wiconseil, a box for each.

import { Checkbox } from '@workers-intelligence-commons/components'
import { useWords } from '../language/i18n.ts'
import { WebView } from '../ui/web.ts'

export function MemberBoxes(props: {
  readonly agents: readonly { readonly id: string; readonly name: string }[]
  readonly chosen: ReadonlySet<string>
  readonly onChange: (chosen: ReadonlySet<string>) => void
}) {
  const t = useWords()

  return (
    <WebView role="group" aria-label={t('conversation:wicamarades')}>
      {props.agents.map((a) => (
        <Checkbox
          key={a.id}
          label={a.name}
          checked={props.chosen.has(a.id)}
          onChange={(e) => {
            const next = new Set(props.chosen)
            if (e.target.checked) next.add(a.id)
            else next.delete(a.id)
            props.onChange(next)
          }}
        />
      ))}
    </WebView>
  )
}
