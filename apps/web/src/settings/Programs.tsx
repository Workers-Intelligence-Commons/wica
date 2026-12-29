// The programs connected to Wica that act for the person, all on one page: those they signed in,
// such as an editor, and those given one of their API keys, which are created, renamed and revoked
// here. Disconnecting a program, or revoking its key, stops it at once.

import type { ApiKeyView, ProgramView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { say, useWords } from '../language/i18n.ts'
import { Aside, Empty, Row, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { NewKey, reachOf, RenameKey } from './ApiKeys.tsx'
import { Confirm, Description, Fold, Loaded, useConfirm } from './frame.tsx'
import { ProgramPermissions } from './Permissions.tsx'
import { dateText, momentText } from './tree.ts'

export function Programs() {
  const t = useWords()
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
      <Description>{t('settings:programsExplained')}</Description>
      <Loaded resource={programs} label={t('settings:programsLoading')}>
        {({ programs: all }) => (
          <Loaded resource={keys} label={t('settings:keysLoading')}>
            {({ keys: held }) => {
              // A key is listed from the keys, which also hold those whose time is over.
              const signedIn = all.filter((program) => program.way === 'signed-in')
              if (signedIn.length + held.length === 0)
                return <Empty>{t('settings:noProgram')}</Empty>
              return (
                <Rows>
                  {signedIn.map((program) => (
                    <Connected
                      key={program.program}
                      program={program.program}
                      name={program.name}
                      facts={[t('settings:signedInAsYou'), reachOf(program.rights)]}
                    >
                      <Button
                        variant="quiet"
                        onClick={() => disconnect.ask(program)}
                        label={t('settings:disconnect')}
                      />
                    </Connected>
                  ))}
                  {held.map((key) => (
                    <Connected
                      key={key.id}
                      program={`key:${key.id}`}
                      name={key.name}
                      facts={[
                        t('settings:usesKey', { date: dateText(key.createdAt) }),
                        reachOf(key.rights),
                        ...(key.expiresAt === null ? [] : [endOf(key.expiresAt)]),
                      ]}
                    >
                      <Button
                        variant="quiet"
                        onClick={() => setRenaming(key)}
                        label={t('settings:rename')}
                      />
                      <Button
                        variant="quiet"
                        onClick={() => revoke.ask(key)}
                        label={t('settings:revoke')}
                      />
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
        title={t('settings:disconnectProgram')}
        action={t('settings:disconnect')}
        question={t('settings:disconnectProgramAsk', { name: disconnect.asked?.name ?? '' })}
      />
      <Confirm
        {...revoke.props}
        title={t('settings:revokeKey')}
        action={t('settings:revoke')}
        question={t('settings:revokeKeyAsk', { name: revoke.asked?.name ?? '' })}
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
  new Date(expiresAt) > new Date()
    ? say('settings:worksUntil', { date: momentText(expiresAt) })
    : say('settings:worksNoLonger', { date: momentText(expiresAt) })

/** One program: its name, what is known of it, and what the person can do with it. */
function Connected(props: {
  /** How a permission names it. */
  readonly program: string
  readonly name: string
  readonly facts: readonly string[]
  readonly children: ReactNode
}) {
  const t = useWords()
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
        <Fold title={t('settings:withoutYou', { name })} more>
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
