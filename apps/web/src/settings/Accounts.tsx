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
import { useWords } from '../language/i18n.ts'
import { listed } from '../language/format.ts'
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
  const t = useWords()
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
      <Description>{t('settings:accountsExplained')}</Description>
      <TurnedAway />
      <Asking />
      <SignUp bySso={bySso} />
      <Heading level={3}>{t('settings:accounts')}</Heading>
      <Loaded resource={accounts} label={t('settings:accountsLoading')}>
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
                      <Aside>
                        {t('settings:createdOn', { date: dateText(account.createdAt) })}
                      </Aside>
                      {account.move === null ? null : (
                        <Aside>{t('settings:notThrough', { sso: ssoName })}</Aside>
                      )}
                      {ends === undefined ? null : (
                        <Aside>
                          {ends.administrator
                            ? t('settings:adminUntil', { date: momentText(ends.until) })
                            : t('settings:notAdminUntil', { date: momentText(ends.until) })}
                        </Aside>
                      )}
                      <Row gap={space[2]}>
                        {account.administrator ? (
                          <Badge status="admitted">{t('settings:administrator')}</Badge>
                        ) : null}
                        {account.deactivatedAt ? (
                          <Badge status="refused">
                            {t('settings:noAccessSince', { date: dateText(account.deactivatedAt) })}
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
                          account.administrator
                            ? t('settings:removeAdmin')
                            : t('settings:makeAdmin')
                        }
                      />
                      {wicaSignsIn && account.deactivatedAt ? (
                        <Button
                          variant="quiet"
                          onClick={() => back.ask(account)}
                          label={t('settings:giveBack')}
                        />
                      ) : null}
                      {account.linkOffered ? (
                        <Button
                          variant="quiet"
                          onClick={() => setLetIn(account)}
                          label={bySso ? t('settings:linkToSso') : t('settings:letThemIn')}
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
        title={
          asked?.make === false ? t('settings:removeAdminTitle') : t('settings:makeAdminTitle')
        }
        action={asked?.make === false ? t('settings:remove') : t('settings:makeAdmin')}
        question={
          asked === null
            ? ''
            : asked.make
              ? t('settings:makeAdminAsk', { name: asked.account.name })
              : asked.account.id === props.self
                ? t('settings:stopAdminAsk')
                : t('settings:removeAdminAsk', { name: asked.account.name })
        }
      />
      <Confirm
        {...back.props}
        title={t('settings:giveBack')}
        action={t('settings:giveBack')}
        question={t('settings:giveBackAsk', { name: back.asked?.name ?? '' })}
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

/** The guests who ask for an account (ADR 0097), each answered in one press. */
function Asking() {
  const t = useWords()
  const { requests } = useAccountRequests()
  const { answer, busy } = useAccountAnswer()
  if (requests.length === 0) return null
  return (
    <>
      <Heading level={3}>{t('settings:asking')}</Heading>
      <Rows>
        {requests.map((request) => (
          <RowItem key={request.email}>
            <View style={styles.account}>
              <WebText style={text.cue}>{request.email}</WebText>
              <Aside>{t('settings:askedOn', { date: dateText(request.askedAt) })}</Aside>
            </View>
            <Spacer />
            <Row gap={space[1]}>
              <Button
                variant="ink"
                busy={busy.on(`accept ${request.email}`)}
                disabled={busy.any}
                onClick={() => answer(request, 'accept')}
                label={t('settings:accept')}
              />
              <Button
                variant="quiet"
                busy={busy.on(`refuse ${request.email}`)}
                disabled={busy.any}
                onClick={() => answer(request, 'refuse')}
                label={t('settings:refuse')}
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
  const t = useWords()
  const account = useAccount()
  if (account.state !== 'ready' || !account.value.turnedAwaySince) return null
  return <P>{t('settings:turnedAway', { date: momentText(account.value.turnedAwaySince) })}</P>
}

/** Who has not come in through the SSO since this Wica moved to it, and what then happens. */
function StillToCome(props: {
  readonly accounts: readonly AdminAccountView[]
  readonly sso: string
}) {
  const t = useWords()
  const late = props.accounts.filter((account) => account.move !== null)
  const { until } = late[0]?.move ?? {}
  if (until === undefined) return null
  const lost = late.filter((account) => account.move?.byAddress === false)
  return (
    <>
      <P>
        {until === null
          ? late.length === 1
            ? t('settings:late', { name: late[0]?.name ?? '', sso: props.sso })
            : t('settings:latePeople', { people: late.length, sso: props.sso })
          : late.length === 1
            ? t('settings:lateUntil', {
                name: late[0]?.name ?? '',
                sso: props.sso,
                date: dateText(until),
              })
            : t('settings:latePeopleUntil', {
                people: late.length,
                sso: props.sso,
                date: dateText(until),
              })}{' '}
        {until === null ? t('settings:nobodyLoses') : t('settings:afterThatDay')}
      </P>
      {lost.length === 0 ? null : (
        <P>
          {t('settings:lost', {
            count: lost.length,
            sso: props.sso,
            names: listed(lost.map((it) => it.name)),
          })}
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
  const t = useWords()
  const found = props.accounts.filter((it) => it.email === null && it.deactivatedAt === null)
  if (found.length === 0) return null
  const own = found.some((it) => it.id === props.self)
  const others = found.filter((it) => it.id !== props.self).map((it) => it.name)
  return (
    <Fold title={t('settings:beforeMove', { people: found.length })}>
      <P>
        {!own
          ? t('settings:noAddress', { count: others.length, names: listed(others) })
          : others.length === 0
            ? t('settings:noAddressYou')
            : t('settings:noAddressYouAnd', {
                names: listed([t('settings:you'), ...others]),
              })}{' '}
        {t('settings:noAddressWhy')}
      </P>
    </Fold>
  )
}

/** A link for someone who lost what lets them in, which the administrator gives them by hand. */
function LetIn(props: {
  readonly account: AdminAccountView
  /** It is the account of the person who reads. */
  readonly own: boolean
  /** The SSO people come in through, to which the link ties the account; `null` without one. */
  readonly sso: string | null
  readonly onClose: () => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const { account, own, sso } = props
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
      title={
        sso === null
          ? t('settings:letInAgain', { name: account.name })
          : t('settings:tieTo', { sso })
      }
      closeLabel={t('common:close')}
    >
      <View style={styles.window}>
        {link === null ? (
          <>
            {sso === null ? (
              <P>{t('settings:letInWhy', { name: account.name })}</P>
            ) : (
              <P>
                {own
                  ? t('settings:tieOwnWhy', { sso, name: account.name })
                  : t('settings:tieWhy', { sso, name: account.name })}
              </P>
            )}
            <Failure>{changes.failure}</Failure>
            <Row>
              <Button
                variant="primary"
                busy={changes.busy}
                onClick={() => void make()}
                label={t('settings:makeLink')}
              />
            </Row>
          </>
        ) : (
          <>
            <WebView role="status">
              <P>
                {own
                  ? t('settings:copyLinkOwn')
                  : t('settings:copyLinkFor', { name: account.name })}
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
                label={copied ? t('settings:copied') : t('settings:copyLink')}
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
