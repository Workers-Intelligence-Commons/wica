// Which Connectors a new Wicamarade uses (ADR 0033): a list of boxes to tick when it is made. Later,
// the person gives it a tool from the tray of tools, in the hall or in its room (rooms/Tools.tsx).

import type { ConnectorView } from '@workers-intelligence-commons/wica-client'
import { useResource } from '@workers-intelligence-commons/wica-react'
import { Checkbox } from '@workers-intelligence-commons/components'
import { useWords } from '../language/i18n.ts'
import { P, Stack } from '../ui/kit.tsx'

/** The Connectors the person can give an agent, or the problem that kept them from loading. */
export function useConnectorList() {
  return useResource((client) => client.connectors())
}

/** One box per Connector, ticked when `chosen` holds it. */
export function ConnectorBoxes(props: {
  readonly connectors: readonly ConnectorView[]
  readonly chosen: ReadonlySet<string>
  readonly onChange: (chosen: ReadonlySet<string>) => void
}) {
  const t = useWords()
  if (props.connectors.length === 0) return <P>{t('setup:noTools')}</P>
  return (
    <Stack gap={0}>
      {props.connectors.map((connector) => (
        <Checkbox
          key={connector.id}
          label={connector.name}
          checked={props.chosen.has(connector.id)}
          onChange={() => {
            const next = new Set(props.chosen)
            if (next.has(connector.id)) next.delete(connector.id)
            else next.add(connector.id)
            props.onChange(next)
          }}
        />
      ))}
    </Stack>
  )
}
