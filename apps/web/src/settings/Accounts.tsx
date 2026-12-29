// Every account on this Wica, for its administrators (ADR 0030): who may create one (ADR 0036),
// who administers it, a link that lets someone in again, and what a move to the accounts of the
// company asks of people (ADR 0081).

import type { AdminAccountView } from '@workers-intelligence-commons/wica-client'
import {
  useAccount,
  useResource,
  useWayIn,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Badge, Button, Dialog } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useAccountRequests } from '../people/account-requests.ts'
import { useAccountAnswer } from '../people/AccountRequestSheet.tsx'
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
import { Confirm, Description, Fold, Loaded, useChanges, useConfirm } from './frame.tsx'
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
  // Which administrations end by themselves, and when.
  const admins = useResource((c) => c.instanceAdmins())
  const way = useWayIn()
  const signIn = way.state === 'ready' && way.value.mode === 'sign-in' ? way.value : null
  const bySso = signIn?.way === 'sso'
  const wicaSignsIn = signIn?.way === 'wica'
  const ssoName = signIn?.way === 'sso' ? signIn.name : ''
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
  const back = useConfirm((account: AdminAccountView) => client.giveAccessBack(account.id), reload)
  const [letIn, setLetIn] = useState<AdminAccountView | null>(null)
  const temporary = admins.state === 'ready' ? admins.value.temporary : []
  return (
    <Stack>
      <Description>Every account on this Wica, and who may create one.</Description>
      <TurnedAway />
      <Asking />
      <SignUp bySso={bySso} />
      <Heading level={3}>Accounts</Heading>
      <Loaded resource={accounts} label="Loading the accounts of this Wica">
        {({ accounts: list }) => (
          <>
            {bySso ? (
              <StillToCome accounts={list} sso={ssoName} />
            ) : wicaSignsIn ? (
              <Unconfirmed accounts={list} self={props.self} />
            ) : null}
            <Rows>
              {list.map((account) => {
                const ends = temporary.find((it) => it.personId === account.id)
                return (
                  <RowItem key={account.id}>
                    <View style={styles.account}>
                      <WebText style={text.cue}>{account.name}</WebText>
                      {account.email === null ? null : <Aside>{account.email}</Aside>}
                      <Aside>Created on {dateText(account.createdAt)}</Aside>
                      {account.move === null ? null : (
                        <Aside>Not signed in through {ssoName} yet</Aside>
                      )}
                      {ends === undefined ? null : (
                        <Aside>
                          {ends.administrator ? 'Administrator' : 'Not an administrator'} until{' '}
                          {momentText(ends.until)}
                        </Aside>
                      )}
                      <Row gap={space[2]}>
                        {account.administrator ? (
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
                      <Button
                        variant="quiet"
                        disabled={changes.busy}
                        onClick={() => adminChange.ask({ account, make: !account.administrator })}
                        label={
                          account.administrator ? 'Remove administrator' : 'Make administrator'
                        }
                      />
                      {wicaSignsIn && account.deactivatedAt ? (
                        <Button
                          variant="quiet"
                          onClick={() => back.ask(account)}
                          label="Give access back"
                        />
                      ) : null}
                      {account.linkOffered ? (
                        <Button
                          variant="quiet"
                          onClick={() => setLetIn(account)}
                          label={bySso ? 'Link to the SSO' : 'Let them in'}
                        />
                      ) : null}
                    </Row>
                  </RowItem>
                )
              })}
            </Rows>
          </>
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
      <Confirm
        {...back.props}
        title="Give access back"
        action="Give access back"
        question={`Give ${back.asked?.name ?? ''} access to this Wica again? They find everything they had. If they have no way to sign in, make them a link with “Let them in”.`}
      />
      {letIn ? (
        <LetIn
          account={letIn}
          own={letIn.id === props.self}
          sso={bySso ? ssoName : null}
          onClose={() => setLetIn(null)}
        />
      ) : null}
    </Stack>
  )
}

/** The guests who ask for an account (ADR 0096), each answered in one press. */
function Asking() {
  const { requests } = useAccountRequests()
  const { answer, busy } = useAccountAnswer()
  if (requests.length === 0) return null
  return (
    <>
      <Heading level={3}>Asking for an account</Heading>
      <Rows>
        {requests.map((request) => (
          <RowItem key={request.email}>
            <View style={styles.account}>
              <WebText style={text.cue}>{request.email}</WebText>
              <Aside>Asked on {dateText(request.askedAt)}</Aside>
            </View>
            <Spacer />
            <Row gap={space[1]}>
              <Button
                variant="ink"
                busy={busy.on(`accept ${request.email}`)}
                disabled={busy.any}
                onClick={() => answer(request, 'accept')}
                label="Accept"
              />
              <Button
                variant="quiet"
                busy={busy.on(`refuse ${request.email}`)}
                disabled={busy.any}
                onClick={() => answer(request, 'refuse')}
                label="Refuse"
              />
            </Row>
          </RowItem>
        ))}
      </Rows>
    </>
  )
}

/** What an administrator can do while strangers use up the emails that let new people in. */
function TurnedAway() {
  const account = useAccount()
  if (account.state !== 'ready' || !account.value.turnedAwaySince) return null
  return (
    <P>
      Wica sends new people a limited number of emails an hour, and on{' '}
      {momentText(account.value.turnedAwaySince)} more were asked for. If you do not expect so many
      people, turn off the creation of accounts by anyone below, and invite those you want: their
      emails always leave. Otherwise it settles by itself.
    </P>
  )
}

/** Who has not come in through the SSO since this Wica moved to it, and what then happens. */
function StillToCome(props: {
  readonly accounts: readonly AdminAccountView[]
  readonly sso: string
}) {
  const late = props.accounts.filter((account) => account.move !== null)
  const { until } = late[0]?.move ?? {}
  if (until === undefined) return null
  const lost = late.filter((account) => account.move?.byAddress === false)
  return (
    <>
      <P>
        {late.length === 1
          ? `${late[0]?.name} has not signed in through ${props.sso} yet`
          : `${late.length} people have not signed in through ${props.sso} yet`}
        {until === null
          ? '. Nobody loses their access before an administrator came in that way: do it first, to see that it works.'
          : `, and ${late.length === 1 ? 'has' : 'have'} until ${dateText(until)}. After that day, their browsers, keys, programs and timers stop until they do. Nothing is erased.`}
      </P>
      {lost.length === 0 ? null : (
        <P>
          {props.sso} cannot find the account of {listed(lost.map((it) => it.name))} by an address
          confirmed on both sides. Give {lost.length === 1 ? 'them' : 'each of them'} a link: opened
          once, it ties their account to {props.sso}.
        </P>
      )}
    </>
  )
}

/** Whom an SSO could not find, before this Wica moves to one; the person who reads comes first. */
function Unconfirmed(props: {
  readonly accounts: readonly AdminAccountView[]
  readonly self: string
}) {
  const found = props.accounts.filter((it) => it.email === null && it.deactivatedAt === null)
  if (found.length === 0) return null
  const own = found.some((it) => it.id === props.self)
  const names = [
    ...(own ? ['You'] : []),
    ...found.filter((it) => it.id !== props.self).map((it) => it.name),
  ]
  return (
    <Fold title={`Before this Wica moves to the accounts of a company: ${names.length} to prepare`}>
      <P>
        {listed(names)} {names.length === 1 && !own ? 'has' : 'have'} no confirmed address. An SSO
        finds the account of someone by that address, so confirm it first, in Settings under
        Profile, once this Wica sends emails. After the move, a link you make here also ties an
        account to the SSO.
      </P>
    </Fold>
  )
}

const listed = (names: readonly string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(names)

/** A link for someone who lost what lets them in, which the administrator gives them by hand. */
function LetIn(props: {
  readonly account: AdminAccountView
  /** It is the account of the person who reads. */
  readonly own: boolean
  /** The SSO people come in through, to which the link ties the account; `null` without one. */
  readonly sso: string | null
  readonly onClose: () => void
}) {
  const client = useWicaClient()
  const { account, own, sso } = props
  const name = own ? 'you' : account.name
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const changes = useChanges()
  const make = async () => {
    if (changes.busy) return
    const made = await changes.run(() => client.makeSignInLink(account.id))
    if (made !== null) setLink(made.url)
  }
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={sso === null ? `Let ${account.name} in again` : `Tie an account to ${sso}`}
      closeLabel="Close"
    >
      <View style={styles.window}>
        {link === null ? (
          <>
            {sso === null ? (
              <P>
                For someone who lost their password or their device: a link that brings them in,
                once, within a day. Whoever opens it comes in as {account.name}, so give it to them
                alone.
              </P>
            ) : (
              <P>
                For {name}, when {sso} does not find {own ? 'your' : 'their'} account: a link that
                leads to {sso}, once, within a day. Whoever opens it and signs in there has the
                account of {account.name} from then on, so{' '}
                {own ? 'keep it to yourself' : 'give it to them alone'}.
              </P>
            )}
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
              <P>
                {own
                  ? 'Copy this link now and open it in this browser.'
                  : `Copy this link now and give it to ${account.name}.`}{' '}
                Wica will not show it again.
              </P>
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
