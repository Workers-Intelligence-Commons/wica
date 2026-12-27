// Every account on this Wica, for its administrators (ADR 0030): who may create one (ADR 0036),
// who administers it, and a link that lets someone in again on a Wica that sends no email.

import type { AdminAccountView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Badge, Button, Dialog } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  Aside,
  Failure,
  Heading,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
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
  const way = useWayIn()
  const bySso = way.state === 'ready' && way.value.mode === 'sign-in' && way.value.way === 'sso'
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
  const [letIn, setLetIn] = useState<AdminAccountView | null>(null)
  const named = admins.state === 'ready' ? admins.value.admins : []
  const temporary = admins.state === 'ready' ? admins.value.temporary : []
  return (
    <Stack>
      <Description>Every account on this Wica, and who may create one.</Description>
      <SignUp bySso={bySso} />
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
                    {account.email === null ? null : <Aside>{account.email}</Aside>}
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
                          No longer has access, since {dateText(account.deactivatedAt)}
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
                    {account.linkOffered ? (
                      <Button
                        variant="quiet"
                        onClick={() => setLetIn(account)}
                        label="Let them in"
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
      {letIn ? <LetIn account={letIn} onClose={() => setLetIn(null)} /> : null}
    </Stack>
  )
}

/** A link for someone who lost what lets them in, which the administrator gives them by hand. */
function LetIn(props: { readonly account: AdminAccountView; readonly onClose: () => void }) {
  const client = useWicaClient()
  const { account } = props
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const changes = useChanges()
  const make = async () => {
    if (changes.busy) return
    const made = await changes.run(() => client.makeSignInLink(account.id))
    if (made !== null) setLink(made.url)
  }
  return (
    <Dialog open onClose={props.onClose} title={`Let ${account.name} in again`} closeLabel="Close">
      <View style={styles.window}>
        {link === null ? (
          <>
            <P>
              For someone who lost their password or their device: a link that brings them in, once,
              within a day. Whoever opens it comes in as {account.name}, so give it to them alone.
            </P>
            <Failure>{changes.failure}</Failure>
            <Row>
              <Button
                variant="primary"
                busy={changes.busy}
                onClick={() => void make()}
                label="Make the link"
              />
            </Row>
          </>
        ) : (
          <>
            <WebView role="status">
              <P>Copy this link now and give it to {account.name}. Wica will not show it again.</P>
            </WebView>
            <Ledger style={styles.link}>{link}</Ledger>
            <Row>
              <Button
                variant="primary"
                onClick={() =>
                  void navigator.clipboard?.writeText(link).then(
                    () => setCopied(true),
                    () => undefined,
                  )
                }
                label={copied ? 'Copied' : 'Copy the link'}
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
  window: { gap: space[4], minWidth: 280, maxWidth: 560 },
  link: { wordBreak: 'break-all' } as never,
})
