// The machines paired with the person (ADR 0012), which run tools for their agents through the
// Machines MCP. A machine pairs from its own command line; this page shows and removes them.

import type { MachineView, VisibilityView } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Badge, Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { Aside, Choice, Empty, Failure, P, Row, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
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
                  <Sharing
                    machine={machine}
                    onShare={async (visibility) => {
                      const shared = await client.setMachineVisibility(machine.id, visibility)
                      setFailure(shared.ok ? null : describe(shared.failure))
                      await reload()
                    }}
                  />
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

const LEVELS = [
  { value: 'private', label: 'my agents' },
  { value: 'organization', label: 'an organization' },
  { value: 'instance', label: 'everyone on this hub' },
] as const

/** Whose agents may use the machine: the person's, an organization's members', or everyone's. */
function Sharing(props: {
  readonly machine: MachineView
  readonly onShare: (visibility: VisibilityView) => Promise<void>
}) {
  const { visibility } = props.machine
  const [level, setLevel] = useState<VisibilityView['level']>(visibility.level)
  const [organization, setOrganization] = useState(
    visibility.level === 'organization' ? visibility.organizationId : '',
  )
  const choose = (next: VisibilityView['level']) => {
    setLevel(next)
    if (next !== 'organization') void props.onShare({ level: next })
  }
  return (
    <>
      <Choice
        label={`Who may use ${props.machine.name}`}
        options={LEVELS}
        value={level}
        onChange={choose}
      />
      {level === 'organization' ? (
        <Row>
          <TextInput
            label="Organization"
            hint="Its identifier; its members' agents may run tools on this machine."
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
          />
          <Button
            disabled={organization.trim() === ''}
            onClick={() =>
              void props.onShare({ level: 'organization', organizationId: organization.trim() })
            }
          >
            Share
          </Button>
        </Row>
      ) : null}
    </>
  )
}
