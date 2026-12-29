// What each Wicamarade may use besides its tools (ADR 0040): its machines, skills and models, and
// what it does without asking (ADR 0084), under its name. A room keeps only the gift of a tool. The section
// also leads back to the house crab, which makes more Wicamarades with the person.

import { useAgents } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { View } from 'react-native'
import { LinkButton } from '../Link.tsx'
import { AgentResources } from '../rooms/Grants.tsx'
import { LiveCrab } from '../rooms/Avatar.tsx'
import { Payer } from '../spending/Payer.tsx'
import { Empty, P, Row, Stack } from '../ui/kit.tsx'
import { Description, Fold } from './frame.tsx'

/** `opened` is the Wicamarade the person came from, which stands first with its settings open. */
export function Wicamarades(props: { readonly opened: string | null }) {
  const { agents: all, isLoading } = useAgents()
  const agents = all.toSorted(
    (a, b) => Number(b.id === props.opened) - Number(a.id === props.opened),
  )
  return (
    <Stack>
      <Description>
        Each Wicamarade uses everything you may use, until you choose for it here, and asks you as
        you choose. You give it a tool in its own room.
      </Description>
      <P>
        The crab that sets Wica up makes Wicamarades with you. Open your conversation with it to
        read it again, or to ask for more.
      </P>
      <Row>
        <LinkButton look="ink" to={{ page: 'house' }} label="Talk to the crab" />
      </Row>
      {isLoading ? (
        <Skeleton lines={3} label="Loading your Wicamarades" />
      ) : agents.length === 0 ? (
        <Empty>No Wicamarade yet. You make one from Home.</Empty>
      ) : (
        agents.map((agent) => (
          <Fold
            key={agent.id}
            title={agent.name}
            open={agents.length === 1 || agent.id === props.opened}
          >
            <View aria-hidden>
              <LiveCrab id={agent.id} size={48} />
            </View>
            {agent.organizationId === null ? <Payer room={agent.id} name={agent.name} /> : null}
            <AgentResources receiver={{ id: agent.id, name: agent.name }} />
          </Fold>
        ))
      )}
    </Stack>
  )
}
