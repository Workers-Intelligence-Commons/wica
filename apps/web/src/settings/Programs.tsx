// The programs connected to Wica that act for the person, all on one page: those they signed in,
// such as an editor, and those given one of their API keys, which are created, renamed and revoked
// here. Disconnecting a program, or revoking its key, stops it at once.

import type { ApiKeyView, ProgramView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Aside, Empty, Row, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { NewKey, reachOf, RenameKey } from './ApiKeys.tsx'
import { Confirm, Description, Fold, Loaded, useConfirm } from './frame.tsx'
import { ProgramPermissions } from './Permissions.tsx'
import { dateText, momentText } from './tree.ts'

export function Programs() {
  const client = useWicaClient()
  const programs = useResource((c) => c.programs())
  const keys = useResource((c) => c.apiKeys())
  const disconnect = useConfirm(
    (program: ProgramView) => client.disconnectProgram(program.program),
    programs.reload,
  )
  const revoke = useConfirm((key: ApiKeyView) => client.revokeApiKey(key.id), keys.reload)
  const [renaming, setRenaming] = useState<ApiKeyView | null>(null)
  return (
    <Stack>
      <Description>
        These programs act for you in Wica, such as an editor you signed in or a script with one of
        your keys. Disconnect one you no longer use.
      </Description>
      <Loaded resource={programs} label="Loading your connected programs">
        {({ programs: all }) => (
          <Loaded resource={keys} label="Loading your API keys">
            {({ keys: held }) => {
              // A key is listed from the keys, which also hold those whose time is over.
              const signedIn = all.filter((program) => program.way === 'signed-in')
              if (signedIn.length + held.length === 0)
                return <Empty>No program is connected.</Empty>
              return (
                <Rows>
                  {signedIn.map((program) => (
                    <Connected
                      key={program.program}
                      program={program.program}
                      name={program.name}
                      facts={['Signed in as you', reachOf(program.rights)]}
                    >
                      <Button
                        variant="quiet"
                        onClick={() => disconnect.ask(program)}
                        label="Disconnect"
                      />
                    </Connected>
                  ))}
                  {held.map((key) => (
                    <Connected
                      key={key.id}
                      program={`key:${key.id}`}
                      name={key.name}
                      facts={[
                        `Uses an API key created on ${dateText(key.createdAt)}`,
                        reachOf(key.rights),
                        ...(key.expiresAt === null ? [] : [endOf(key.expiresAt)]),
                      ]}
                    >
                      <Button variant="quiet" onClick={() => setRenaming(key)} label="Rename" />
                      <Button variant="quiet" onClick={() => revoke.ask(key)} label="Revoke" />
                    </Connected>
                  ))}
                </Rows>
              )
            }}
          </Loaded>
        )}
      </Loaded>
      <NewKey onCreated={keys.reload} />
      <Confirm
        {...disconnect.props}
        title="Disconnect a program"
        action="Disconnect"
        question={`Disconnect “${disconnect.asked?.name ?? ''}”? It stops acting for you at once, until you sign it in again.`}
      />
      <Confirm
        {...revoke.props}
        title="Revoke a key"
        action="Revoke"
        question={`Revoke the key “${revoke.asked?.name ?? ''}”? Programs that use it stop at once, for good.`}
      />
      {renaming ? (
        <RenameKey
          apiKey={renaming}
          onClose={() => setRenaming(null)}
          onDone={async () => {
            setRenaming(null)
            await keys.reload()
          }}
        />
      ) : null}
    </Stack>
  )
}

/** Until when a key works, or since when it no longer does. */
const endOf = (expiresAt: string) =>
  `${new Date(expiresAt) > new Date() ? 'Works until' : 'No longer works since'} ${momentText(expiresAt)}`

/** One program: its name, what is known of it, and what the person can do with it. */
function Connected(props: {
  /** How a permission names it. */
  readonly program: string
  readonly name: string
  readonly facts: readonly string[]
  readonly children: ReactNode
}) {
  const { name } = props
  return (
    <RowItem>
      <View style={styles.connected}>
        <Row gap={space[1]}>
          <View style={styles.program}>
            <WebText style={text.cue}>{name}</WebText>
            {props.facts.map((fact) => (
              <Aside key={fact}>{fact}</Aside>
            ))}
          </View>
          <Spacer />
          {props.children}
        </Row>
        <Fold title={`What ${name} may do without you`} more>
          <ProgramPermissions program={props.program} name={name} />
        </Fold>
      </View>
    </RowItem>
  )
}

const styles = StyleSheet.create({
  connected: { flex: 1, gap: space[2], minWidth: 0 },
  program: { flexShrink: 1, gap: space[1] },
})
