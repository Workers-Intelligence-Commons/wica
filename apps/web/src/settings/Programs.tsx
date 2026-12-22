// The programs connected to Wica that act for the person: those they signed in, such as an editor,
// and those given one of their API keys. Disconnecting one stops it at once.

import { AGENTS_RIGHT, type ProgramView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { StyleSheet, View } from 'react-native'
import { Aside, Empty, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, Description, Loaded, useConfirm } from './frame.tsx'

const WAYS: Record<ProgramView['way'], string> = {
  'signed-in': 'Signed in as you',
  key: 'Uses one of your API keys',
}

const reachOf = (program: ProgramView) =>
  program.rights.length === 1 && program.rights[0] === AGENTS_RIGHT
    ? 'Your Wicamarades only'
    : 'Everything you can do'

export function Programs() {
  const client = useWicaClient()
  const programs = useResource((c) => c.programs())
  const disconnect = useConfirm(
    (program: ProgramView) => client.disconnectProgram(program.program),
    programs.reload,
  )
  return (
    <Stack>
      <Description>
        These programs act for you in Wica, such as an editor you signed in or a script with one of
        your keys. Disconnect one you no longer use.
      </Description>
      <Loaded resource={programs} label="Loading your connected programs">
        {({ programs: list }) =>
          list.length === 0 ? (
            <Empty>No program is connected.</Empty>
          ) : (
            <Rows>
              {list.map((program) => (
                <RowItem key={program.program}>
                  <View style={styles.program}>
                    <WebText style={text.cue}>{program.name}</WebText>
                    <Aside>{WAYS[program.way]}</Aside>
                    <Aside>{reachOf(program)}</Aside>
                  </View>
                  <Spacer />
                  <Button
                    variant="quiet"
                    onClick={() => disconnect.ask(program)}
                    label="Disconnect"
                  />
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Confirm
        {...disconnect.props}
        title="Disconnect a program"
        action="Disconnect"
        question={
          disconnect.asked?.way === 'key'
            ? `Disconnect “${disconnect.asked.name}”? Its key stops working at once, for good.`
            : `Disconnect “${disconnect.asked?.name ?? ''}”? It stops acting for you at once, until you sign it in again.`
        }
      />
    </Stack>
  )
}

const styles = StyleSheet.create({ program: { flexShrink: 1, gap: space[1] } })
