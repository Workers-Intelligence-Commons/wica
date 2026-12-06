// The machines paired with the person (ADR 0012), which run tools for their agents through the
// Machines MCP. A machine pairs from its own command line; this page shows and removes them.

import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Badge, Button } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { Aside, Empty, Failure, P, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
import { text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Shown, useLoad } from './load.tsx'

export function Machines() {
  const client = useHubClient()
  const [loaded, reload] = useLoad(client.machines)
  const [failure, setFailure] = useState<string | null>(null)
  return (
    <Stack>
      <P>
        Your computers that run tools for your agents: files, a terminal, programs. Pair a computer
        from Wica's command line on it, then approve the code it shows on the{' '}
        <Link to={{ page: 'pair', code: '' }}>pairing page</Link>.
      </P>
      <Shown loaded={loaded} label="Loading your machines">
        {({ machines }) =>
          machines.length === 0 ? (
            <Empty>No machine yet.</Empty>
          ) : (
            <Rows>
              {machines.map((machine) => (
                <RowItem key={machine.id}>
                  <WebText style={text.cue}>{machine.name}</WebText>
                  <Badge status={machine.online ? 'admitted' : 'neutral'}>
                    {machine.online ? 'online' : 'offline'}
                  </Badge>
                  {machine.description ? (
                    <Aside>
                      {machine.description.os} {machine.description.arch}
                    </Aside>
                  ) : null}
                  <Spacer />
                  <Button
                    variant="quiet"
                    onClick={() =>
                      void client.removeMachine(machine.id).then((removed) => {
                        setFailure(removed.ok ? null : describe(removed.failure))
                        return reload()
                      })
                    }
                  >
                    Remove
                  </Button>
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Shown>
      <Failure>{failure}</Failure>
    </Stack>
  )
}
