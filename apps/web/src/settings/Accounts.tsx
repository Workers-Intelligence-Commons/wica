// Every account on this Wica, for its administrators (ADR 0030): who may create one (ADR 0036),
// who administers it, and a new password for someone who lost theirs on a Wica that sends no
// email.

import type { AdminAccountView } from '@workers-intelligence-commons/wica-client'
import {
  useResource,
  useSignInMethods,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Badge, Button, Dialog, NewPasswordField } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  Aside,
  Failure,
  Heading,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { Confirm, Description, Loaded, useChanges, useConfirm } from './frame.tsx'
import { SignUp } from './SignUp.tsx'
import { dateText, momentText } from './tree.ts'

/** A change of someone's administration of this Wica, which asks first. */
type AdminChange = { readonly account: AdminAccountView; readonly make: boolean }

export function Accounts(props: {
  /** The person who reads the list. */
  readonly self: string
  /** Called once the person removed their own administration. */
  readonly onLeft: () => Promise<void>
}) {
  const client = useWicaClient()
  const accounts = useResource((c) => c.accounts())
  // The administrators named here; those the configuration names stay administrators.
  const admins = useResource((c) => c.instanceAdmins())
  const methods = useSignInMethods()
  const reload = async () => {
    await Promise.all([accounts.reload(), admins.reload()])
  }
  const changes = useChanges(reload)
  const adminChange = useConfirm(async ({ account, make }: AdminChange) => {
    const changed = await client.setInstanceAdmin(account.id, make)
    if (changed.ok && !make && account.id === props.self) await props.onLeft()
    return changed
  }, reload)
  const asked = adminChange.asked
  const [password, setPassword] = useState<AdminAccountView | null>(null)
  const labelOf = (method: string) =>
    methods.state === 'ready'
      ? (methods.value.methods.find((m) => m.id === method)?.label ?? method)
      : method
  const named = admins.state === 'ready' ? admins.value.admins : []
  const temporary = admins.state === 'ready' ? admins.value.temporary : []
  return (
    <Stack>
      <Description>Every account on this Wica, and who may create one.</Description>
      <SignUp />
      <Heading level={3}>Accounts</Heading>
      <Loaded resource={accounts} label="Loading the accounts of this Wica">
        {({ accounts: list }) => (
          <Rows>
            {list.map((account) => {
              const fromConfiguration = account.administrator && !named.includes(account.id)
              const ends = temporary.find((it) => it.personId === account.id)
              return (
                <RowItem key={account.id}>
                  <View style={styles.account}>
                    <WebText style={text.cue}>{account.name}</WebText>
                    <Aside>{account.signIn.map(labelOf).join(', ')}</Aside>
                    <Aside>Created on {dateText(account.createdAt)}</Aside>
                    {ends === undefined ? null : (
                      <Aside>
                        {ends.administrator ? 'Administrator' : 'Not an administrator'} until{' '}
                        {momentText(ends.until)}
                      </Aside>
                    )}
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
                        onClick={() => adminChange.ask({ account, make: !account.administrator })}
                        label={
                          account.administrator ? 'Remove administrator' : 'Make administrator'
                        }
                      />
                    )}
                    {account.passwordReset ? (
                      <Button
                        variant="quiet"
                        onClick={() => setPassword(account)}
                        label="Set a new password"
                      />
                    ) : null}
                  </Row>
                </RowItem>
              )
            })}
          </Rows>
        )}
      </Loaded>
      <Failure>{changes.failure}</Failure>
      <Confirm
        {...adminChange.props}
        title={asked?.make === false ? 'Remove an administrator' : 'Make an administrator'}
        action={asked?.make === false ? 'Remove' : 'Make administrator'}
        question={
          asked === null
            ? ''
            : asked.make
              ? `Make ${asked.account.name} an administrator? They can then manage every account, organization and setting of this Wica.`
              : asked.account.id === props.self
                ? 'Stop being an administrator of this Wica? You lose access to these settings.'
                : `Remove ${asked.account.name} as an administrator? They lose access to the settings of this Wica.`
        }
      />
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
                busy={changes.busy}
                disabled={!password}
                onClick={() => void set()}
                label="Set"
              />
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
