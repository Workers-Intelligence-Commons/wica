// Every account on this Wica, for its administrators (ADR 0030): who administers it, and a new
// password for someone who lost theirs on a Wica that sends no email.

import type { AdminAccountView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Badge, Button, Dialog, NewPasswordField } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Aside, Failure, P, Row, RowItem, Rows, Spacer, Stack, submitOnEnter } from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { Description, Loaded, useChanges } from './frame.tsx'
import { dateText } from './tree.ts'

export function Accounts() {
  const client = useWicaClient()
  const accounts = useResource((c) => c.accounts())
  // The administrators named here; those the configuration names stay administrators.
  const admins = useResource((c) => c.instanceAdmins())
  const methods = useResource((c) => c.signInMethods())
  const reload = async () => {
    await Promise.all([accounts.reload(), admins.reload()])
  }
  const changes = useChanges(reload)
  const [password, setPassword] = useState<AdminAccountView | null>(null)
  const labelOf = (method: string) =>
    methods.state === 'ready'
      ? (methods.value.methods.find((m) => m.id === method)?.label ?? method)
      : method
  const named = admins.state === 'ready' ? admins.value.admins : []
  return (
    <Stack>
      <Description>Every account on this Wica.</Description>
      <Loaded resource={accounts} label="Loading the accounts of this Wica">
        {({ accounts: list }) => (
          <Rows>
            {list.map((account) => {
              const fromConfiguration = account.administrator && !named.includes(account.id)
              return (
                <RowItem key={account.id}>
                  <View style={styles.account}>
                    <WebText style={text.cue}>{account.name}</WebText>
                    <Aside>{account.signIn.map(labelOf).join(', ')}</Aside>
                    <Aside>Created on {dateText(account.createdAt)}</Aside>
                    <Row gap={space[2]}>
                      {fromConfiguration ? (
                        <Badge status="neutral">Administrator from the configuration</Badge>
                      ) : account.administrator ? (
                        <Badge status="admitted">Administrator</Badge>
                      ) : null}
                      {account.deactivatedAt ? (
                        <Badge status="refused">
                          Deactivated by your company's directory on{' '}
                          {dateText(account.deactivatedAt)}
                        </Badge>
                      ) : null}
                    </Row>
                  </View>
                  <Spacer />
                  <Row gap={space[1]}>
                    {fromConfiguration ? null : (
                      <Button
                        variant="quiet"
                        disabled={changes.busy}
                        onClick={() =>
                          void changes.run(() =>
                            client.setInstanceAdmin(account.id, !account.administrator),
                          )
                        }
                      >
                        {account.administrator ? 'Remove administrator' : 'Make administrator'}
                      </Button>
                    )}
                    {account.passwordReset ? (
                      <Button variant="quiet" onClick={() => setPassword(account)}>
                        Set a new password
                      </Button>
                    ) : null}
                  </Row>
                </RowItem>
              )
            })}
          </Rows>
        )}
      </Loaded>
      <Failure>{changes.failure}</Failure>
      {password ? <NewPassword account={password} onClose={() => setPassword(null)} /> : null}
    </Stack>
  )
}

function NewPassword(props: { readonly account: AdminAccountView; readonly onClose: () => void }) {
  const client = useWicaClient()
  const [password, setPassword] = useState('')
  const [done, setDone] = useState(false)
  const changes = useChanges()
  const set = async () => {
    if (changes.busy || !password) return
    const changed = await changes.run(
      () => client.setAccountPassword(props.account.id, password),
      (failure) =>
        failure._tag === 'NotOffered'
          ? 'Wica sends password links by email, so the person can choose a new password themselves.'
          : null,
    )
    if (changed !== null) setDone(true)
  }
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={`Set a new password for ${props.account.name}`}
      closeLabel="Close"
    >
      <View style={styles.window}>
        {done ? (
          <WebView role="status">
            <P>Password changed. Send it to the person yourself.</P>
          </WebView>
        ) : (
          <>
            <NewPasswordField
              label="New password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              {...submitOnEnter(() => void set())}
            />
            <Failure>{changes.failure}</Failure>
            <Row>
              <Button
                variant="primary"
                disabled={changes.busy || !password}
                onClick={() => void set()}
              >
                Set
              </Button>
            </Row>
          </>
        )}
      </View>
    </Dialog>
  )
}

const styles = StyleSheet.create({
  account: { flexShrink: 1, gap: space[1] },
  window: { gap: space[4], minWidth: 280 },
})
