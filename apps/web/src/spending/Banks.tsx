// The banks (ADR 0089): how much others may spend through a key of the person, who they are, and who
// spent how much. What anyone wrote is never here, and neither is the key.

import type {
  BankPageView,
  BanksView,
  PersonView,
  RoomLinkView,
  SharedAccessView,
} from '@workers-intelligence-commons/wica-client/api'
import { useAround, useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Dialog,
  Select,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { useEffect, useState } from 'react'
import { ProviderLogo } from '../composer/ProviderLogo.tsx'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { Link, LinkButton } from '../Link.tsx'
import { navigate, type Route } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { Face } from '../people/Face.tsx'
import { firstNameOf, handleOf, usePeople } from '../people/people.ts'
import { Column, Title } from '../people/PersonScreen.tsx'
import { addressOf, Faces, nobodyWords, usernameIn } from '../people/ShareWindow.tsx'
import { Blocking } from '../rooms/HouseCrab.tsx'
import { Room } from '../rooms/Room.tsx'
import { Confirm, useConfirm } from '../settings/frame.tsx'
import { useBusy } from '../ui/busy.ts'
import { Choice, Failure, Help, P, Row, submitOnEnter, Unread } from '../ui/kit.tsx'
import { Menu, MenuRow } from '../ui/Menu.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { creditAsks, money, moneyIn, useBanks, wrongAmount } from './banks.ts'
import { CreditSheet } from './CreditSheet.tsx'
import { amount, replies } from './words.ts'

const SPENDING: Route = { page: 'spending', of: null, bank: null }
const pageOf = (bank: string): Route => ({ page: 'spending', of: null, bank })

/** The banks on the page of spending: those of the person, and those they may spend from. */
export function Banks(props: {
  readonly guest: boolean
  /** Whether the page already shows a key; without one it offers to connect the first above. */
  readonly anyKey: boolean
}) {
  const t = useWords()
  const banks = useBanks()
  const [making, setMaking] = useState(false)
  if (banks.state === 'loading') return <Skeleton lines={3} label={t('spending:banksLoading')} />
  if (banks.state === 'failed')
    return <Unread onRetry={banks.reload}>{describe(banks.failure)}</Unread>
  const { value } = banks
  return (
    <>
      {value.lent.length === 0 ? null : (
        <>
          <Title>{t('spending:banksLent')}</Title>
          <Lent view={value} />
        </>
      )}
      {props.guest ? null : (
        <>
          <Title>{t('spending:banksYours')}</Title>
          <Help>{t('spending:bankExplained')}</Help>
          {value.banks.length === 0 ? null : (
            <WebView role="list" style={classes('wica-keys')}>
              {value.banks.map((bank) => (
                <WebView key={bank.id} role="listitem" style={classes('wica-key')}>
                  <Link to={pageOf(bank.id)} classNames="wica-key-face wic-focus">
                    <ProviderLogo provider={bank.provider} />
                    <WebView style={classes('wica-key-words')}>
                      <WebText style={classes('wica-strong')}>{bank.name}</WebText>
                      <WebText style={classes('wica-spent-help')}>
                        {!bank.works
                          ? t('spending:bankKeyGone')
                          : bank.asks.length > 0
                            ? t('spending:creditWaits', { count: bank.asks.length })
                            : t('spending:spentOn', {
                                amount: amount(bank.spent),
                                provider: bank.provider.name,
                              })}
                      </WebText>
                    </WebView>
                    <WebText style={classes('wica-key-amount')}>
                      {t('spending:leftOfAmount', {
                        left: amount(bank.left),
                        amount: amount(bank.amount),
                      })}
                    </WebText>
                    <Icon name="caret-right" size={16} />
                  </Link>
                </WebView>
              ))}
            </WebView>
          )}
          {value.keys.length === 0 ? (
            <>
              <Help>{t('spending:bankNeedsKey')}</Help>
              {props.anyKey ? (
                <WebView style={classes('wica-start')}>
                  <LinkButton
                    look="ink"
                    to={{ page: 'settings', place: { group: 'you', section: 'models' } }}
                    label={t('spending:connectKey')}
                  />
                </WebView>
              ) : null}
            </>
          ) : (
            <WebView style={classes('wica-start')}>
              <Button
                variant="ink"
                onClick={() => setMaking(true)}
                label={t('spending:makeABank')}
              />
            </WebView>
          )}
          {making ? <MakeBank keys={value.keys} onClose={() => setMaking(false)} /> : null}
        </>
      )}
    </>
  )
}

function Lent({ view }: { readonly view: BanksView }) {
  const t = useWords()
  return (
    <WebView role="list" style={classes('wica-keys')}>
      {view.lent.map((bank) => {
        const owner = view.people.find(({ id }) => id === bank.owner)
        return (
          <WebView key={bank.id} role="listitem" style={classes('wica-key')}>
            <WebView style={classes('wica-key-face')}>
              <ProviderLogo provider={bank.provider} />
              <WebView style={classes('wica-key-words')}>
                <WebText style={classes('wica-strong')}>{bank.name}</WebText>
                <WebText style={classes('wica-spent-help')}>
                  {t(bank.asked ? 'spending:paysAsked' : 'spending:pays', {
                    who: owner === undefined ? t('people:someone') : handleOf(owner),
                  })}
                </WebText>
              </WebView>
              <WebText style={classes('wica-key-amount')}>
                {t('spending:leftForYou', { amount: amount(bank.left) })}
              </WebText>
            </WebView>
          </WebView>
        )
      })}
    </WebView>
  )
}

/** A new bank: a name, the key that pays, how much, and how much for each one. */
function MakeBank(props: { readonly keys: BanksView['keys']; readonly onClose: () => void }) {
  const t = useWords()
  const { keys } = props
  const client = useWicaClient()
  const busy = useBusy()
  const [name, setName] = useState<string>(() => t('spending:defaultName'))
  const [provider, setProvider] = useState(keys[0]!.id)
  const [holds, setHolds] = useState('5')
  const [each, setEach] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const make = () =>
    void busy.run('make', async () => {
      const total = moneyIn(holds)
      const perPerson = each.trim() === '' ? null : moneyIn(each)
      if (name.trim() === '') return setFailure(t('spending:giveName'))
      if (total === null || (each.trim() !== '' && perPerson === null))
        return setFailure(wrongAmount())
      const made = await client.makeBank({ name: name.trim(), provider, amount: total, perPerson })
      if (!made.ok)
        return setFailure(
          made.failure._tag === 'InvalidRequest' && made.failure.reason
            ? made.failure.reason
            : describe(made.failure),
        )
      navigate(pageOf(made.value.id))
    })
  return (
    <Dialog open title={t('spending:makeABank')} onClose={props.onClose}>
      <WebView style={classes('wica-share')}>
        <TextInput
          label={t('spending:itsName')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {keys.length === 1 ? (
          <P>{t('spending:yourKeyPays', { provider: keys[0]!.name })}</P>
        ) : (
          <Select
            label={t('spending:keyThatPays')}
            hint={t('spending:keyThatPaysHint')}
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            options={keys.map((key) => ({ value: key.id, label: key.name }))}
          />
        )}
        <TextInput
          label={t('spending:howMuch')}
          hint={t('spending:howMuchHint')}
          inputMode="decimal"
          value={holds}
          onChange={(e) => setHolds(e.target.value)}
        />
        <TextInput
          label={t('spending:mostEach')}
          hint={t('spending:mostEachHint')}
          inputMode="decimal"
          value={each}
          onChange={(e) => setEach(e.target.value)}
          {...submitOnEnter(make)}
        />
        <Failure>{failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={busy.on('make')}
            onClick={make}
            label={t('spending:makeTheBank')}
          />
        </Row>
        <Help>{t('spending:opensToNobody')}</Help>
      </WebView>
    </Dialog>
  )
}

/** One bank: what is left, who waits, who may spend from it and who did. */
export function BankPage(props: { readonly id: string }) {
  const t = useWords()
  const { id } = props
  const client = useWicaClient()
  const { reload: around } = useAround()
  // Read again as often as the banks are, since others spend from it meanwhile.
  const banks = useBanks()
  const stamp = banks.state === 'ready' ? banks.value.banks.find((it) => it.id === id) : undefined
  const read = useResource((c) => c.bank(id), id, 'bank')
  const access = useResource((c) => c.access('bank', id), id, 'bank-access')
  const now = JSON.stringify(stamp ?? null)
  const [reloadBank, reloadAccess] = [read.reload, access.reload]
  useEffect(() => {
    void reloadBank()
    void reloadAccess()
  }, [now, reloadBank, reloadAccess])
  const notice = useNotice()
  const reload = async () => {
    await Promise.all([banks.reload(), read.reload(), access.reload(), around()])
  }
  const name = read.state === 'ready' ? read.value.name : t('spending:bank')
  const removal = useConfirm(async (bank: string) => {
    const removed = await client.removeBank(bank)
    if (removed.ok) {
      notice({ text: t('spending:bankRemoved', { name }) })
      navigate(SPENDING, { replace: true })
      void banks.reload()
    }
    return removed
  })
  const back = { to: SPENDING, label: t('spending:back'), word: t('spending:title') }
  return (
    <Room
      title={name}
      crab={null}
      icon="coins"
      find={false}
      views={[]}
      back={back}
      explain="bank"
      actions={
        read.state !== 'ready' ? null : (
          <Menu label={t('spending:actionsFor', { name })}>
            {(close) => (
              <MenuRow
                icon="trash"
                label={t('spending:removeBank')}
                danger
                onPress={() => {
                  close()
                  removal.ask(id)
                }}
              />
            )}
          </Menu>
        )
      }
    >
      <Column>
        {read.state === 'loading' || (read.state === 'ready' && access.state === 'loading') ? (
          <Skeleton lines={6} label={t('spending:bankLoading')} />
        ) : read.state === 'failed' ? (
          read.failure._tag === 'UnknownBank' ? (
            <Blocking
              title={t('spending:noBank')}
              action={<LinkButton look="primary" to={SPENDING} label={t('spending:back')} />}
            >
              {t('spending:noBankWhy')}
            </Blocking>
          ) : (
            <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
          )
        ) : access.state === 'ready' ? (
          <Bank bank={read.value} access={access.value} reload={reload} />
        ) : access.state === 'failed' ? (
          <Unread onRetry={access.reload}>{describe(access.failure)}</Unread>
        ) : null}
      </Column>
      <Confirm
        {...removal.props}
        title={t('spending:removeNamed', { name })}
        action={t('spending:removeBank')}
        question={t('spending:removeAsk', { name })}
      />
    </Room>
  )
}

function Bank(props: {
  readonly bank: BankPageView
  readonly access: SharedAccessView
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const { bank, access, reload } = props
  const [sharing, setSharing] = useState(false)
  const asks = creditAsks({ banks: [bank], lent: [], keys: [], people: bank.people })
  const holds = { amount: amount(bank.amount), provider: bank.provider.name }
  const nobody = access.access.length === 0 && access.links.length === 0
  return (
    <>
      <WebView style={classes('wica-spent-total')}>
        <WebText role="heading" aria-level={2} style={classes('wica-spent-amount')}>
          {amount(bank.left)}
        </WebText>
        <WebText style={classes('wica-spent-what')}>
          {bank.held > 0
            ? t('spending:leftOfHeld', { ...holds, held: amount(bank.held) })
            : t('spending:leftOf', holds)}
        </WebText>
        <WebView style={classes('wica-meter')} aria-hidden>
          <WebView
            style={[
              classes('wica-meter-fill'),
              { width: `${Math.round(Math.min(1, bank.left / bank.amount) * 100)}%` },
            ]}
          />
        </WebView>
      </WebView>
      {bank.works ? null : (
        <WebView style={classes('wica-focal')}>
          <WebView role="status" style={classes('wica-result')}>
            <WebText style={classes('wica-tape')}>{t('spending:keyGone')}</WebText>
            <WebText style={classes('wica-result-text')}>
              {t('spending:keyGoneWhy', { provider: bank.provider.name })}
            </WebText>
            <LinkButton
              look="primary"
              to={{ page: 'settings', place: { group: 'you', section: 'models' } }}
              label={t('spending:connectTheKey')}
            />
          </WebView>
        </WebView>
      )}
      {asks.map((asked, i) => (
        <WebView key={asked.ask.person} style={classes('wica-focal')}>
          <CreditSheet asked={asked} onBank second={i > 0 || !bank.works} onDone={reload} />
        </WebView>
      ))}
      <Title>{t('spending:whoCanSpend')}</Title>
      {nobody ? <Help>{t('spending:nobodyCan')}</Help> : null}
      <Spenders bank={bank} access={access} reload={reload} />
      <WebView style={classes('wica-start')}>
        <Button
          variant={asks.length === 0 && bank.works && nobody ? 'primary' : 'ink'}
          onClick={() => setSharing(true)}
          label={t('spending:shareBank')}
        />
      </WebView>
      <Title>{t('spending:whoSpent')}</Title>
      {bank.spenders.length === 0 ? (
        <Help>{t('spending:nobodySpent')}</Help>
      ) : (
        <WebView role="list" style={classes('wica-members')}>
          {bank.spenders.map((it) => {
            const person = bank.people.find(({ id }) => id === it.person)
            return (
              <WebView key={it.person ?? 'erased'} role="listitem" style={classes('wica-member')}>
                {person === undefined ? null : <Face person={person} size={34} />}
                <WebView style={classes('wica-member-name')}>
                  <WebText style={classes('wica-strong')}>
                    {it.person === null
                      ? t('spending:erasedPerson')
                      : (person?.name ?? t('people:someone'))}
                  </WebText>
                  <WebText style={classes('wica-handle')}>
                    {it.extra > 0
                      ? t('spending:andExtra', {
                          replies: replies(it.calls),
                          amount: money(it.extra),
                        })
                      : replies(it.calls)}
                  </WebText>
                </WebView>
                <WebText style={classes('wica-key-cost')}>{amount(it.spent)}</WebText>
              </WebView>
            )
          })}
        </WebView>
      )}
      <Title>{t('spending:howMuchItHolds')}</Title>
      <AddCredit bank={bank} reload={reload} />
      <EachPerson bank={bank} reload={reload} />
      {sharing ? (
        <ShareBank bank={bank} access={access} reload={reload} onClose={() => setSharing(false)} />
      ) : null}
    </>
  )
}

/** Those who may spend from it, by name and by a link, each with the way to take it back. */
function Spenders(props: {
  readonly bank: BankPageView
  readonly access: SharedAccessView
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const { bank, access, reload } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const ids = [
    ...new Set(access.access.flatMap(({ with: it }) => (it.kind === 'person' ? [it.id] : []))),
  ]
  const take = (person: PersonView) =>
    void busy.run(person.id, async () => {
      const taken = await client.takeAccess('bank', bank.id, {
        with: { kind: 'person', id: person.id },
      })
      notice(
        taken.ok
          ? { text: t('spending:canNoLongerSpend', { name: firstNameOf(person), bank: bank.name }) }
          : { text: describe(taken.failure), warn: true },
      )
      await reload()
    })
  return (
    <>
      {access.links.map((link) => (
        <BankLink key={link.id} bank={bank} link={link} reload={reload} />
      ))}
      {ids.length === 0 ? null : (
        <WebView role="list" style={classes('wica-members')}>
          {ids.map((id) => {
            const person = access.people.find((it) => it.id === id) ?? {
              id,
              name: t('people:someone'),
              username: null,
            }
            const named = access.access.some(
              (it) => it.with.kind === 'person' && it.with.id === id && it.link === undefined,
            )
            return (
              <WebView key={id} role="listitem" style={classes('wica-member')}>
                <Face person={person} size={34} />
                <WebView style={classes('wica-member-name')}>
                  <WebText style={classes('wica-strong')}>{person.name}</WebText>
                  <WebText style={classes('wica-handle')}>
                    {named
                      ? person.username === null
                        ? t('spending:noAccountYet')
                        : `@${person.username}`
                      : t('spending:cameByLink')}
                  </WebText>
                </WebView>
                <Button
                  variant="quiet"
                  busy={busy.on(id)}
                  onClick={() => take(person)}
                  label={t('people:remove')}
                />
              </WebView>
            )
          })}
        </WebView>
      )}
    </>
  )
}

function BankLink(props: {
  readonly bank: BankPageView
  readonly link: RoomLinkView
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const { bank, link, reload } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const [copied, setCopied] = useState(false)
  const address = addressOf(link)
  return (
    <WebView style={classes('wica-share-part')}>
      <WebText role="heading" aria-level={3} style={classes('wica-share-title')}>
        {t('spending:bankLinkOpen')}
      </WebText>
      <WebText style={classes('wica-address')} selectable>
        {address}
      </WebText>
      <Help>
        {[
          bank.perPerson === null
            ? t('spending:bankLinkGives')
            : t('spending:bankLinkGivesUpTo', { amount: money(bank.perPerson) }),
          link.people === 0
            ? t('people:nobodyCame')
            : t('spending:bankCame', { count: link.people }),
          t('spending:bankClosing'),
        ].join(' ')}
      </Help>
      <Row>
        <Button
          variant="ink"
          onClick={() =>
            void navigator.clipboard?.writeText(address).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
          label={copied ? t('people:copied') : t('people:copyLink')}
        />
        <Button
          variant="quiet"
          busy={busy.on('close')}
          onClick={() =>
            void busy.run('close', async () => {
              const closed = await client.closeLink('bank', bank.id, link.id)
              if (!closed.ok) notice({ text: describe(closed.failure), warn: true })
              await reload()
            })
          }
          label={t('people:closeLink')}
        />
      </Row>
    </WebView>
  )
}

/** Puts more in it: what was put in last, in one press. */
function AddCredit(props: { readonly bank: BankPageView; readonly reload: () => Promise<void> }) {
  const t = useWords()
  const { bank } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const [typed, setTyped] = useState(String(bank.step))
  const [failure, setFailure] = useState<string | null>(null)
  const add = () =>
    void busy.run('add', async () => {
      const more = moneyIn(typed)
      if (more === null) return setFailure(wrongAmount())
      setFailure(null)
      const added = await client.creditBank(bank.id, more)
      if (!added.ok) return setFailure(describe(added.failure))
      notice({ text: t('spending:added', { amount: money(more), bank: bank.name }) })
      await props.reload()
    })
  return (
    <WebView style={classes('wica-ask-contact')}>
      <TextInput
        label={t('spending:addCreditDollars')}
        hint={t('spending:addCreditHint', {
          amount: money(bank.amount),
          spent: amount(bank.spent),
        })}
        inputMode="decimal"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        error={failure ?? undefined}
        {...submitOnEnter(add)}
      />
      <Button variant="ink" busy={busy.on('add')} onClick={add} label={t('spending:addCredit')} />
    </WebView>
  )
}

/** The most each person may spend of it. */
function EachPerson(props: { readonly bank: BankPageView; readonly reload: () => Promise<void> }) {
  const t = useWords()
  const { bank } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const [typed, setTyped] = useState(bank.perPerson === null ? '' : String(bank.perPerson))
  const [failure, setFailure] = useState<string | null>(null)
  const save = () =>
    void busy.run('save', async () => {
      const most = typed.trim() === '' ? null : moneyIn(typed)
      if (most === null && typed.trim() !== '') return setFailure(wrongAmount())
      setFailure(null)
      const changed = await client.changeBank(bank.id, { perPerson: most })
      if (!changed.ok) return setFailure(describe(changed.failure))
      notice({
        text:
          most === null ? t('spending:eachAll') : t('spending:eachUpTo', { amount: money(most) }),
      })
      await props.reload()
    })
  return (
    <WebView style={classes('wica-ask-contact')}>
      <TextInput
        label={t('spending:mostEach')}
        hint={t('spending:mostEachCounts')}
        inputMode="decimal"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        error={failure ?? undefined}
        {...submitOnEnter(save)}
      />
      <Button variant="ink" busy={busy.on('save')} onClick={save} label={t('spending:save')} />
    </WebView>
  )
}

/** Opens the bank to someone, by name or by a link, which sets how much each one may spend. */
function ShareBank(props: {
  readonly bank: BankPageView
  readonly access: SharedAccessView
  readonly reload: () => Promise<void>
  readonly onClose: () => void
}) {
  const t = useWords()
  const { bank, access } = props
  const [way, setWay] = useState<'person' | 'link'>('person')
  return (
    <Dialog open title={t('people:shareNamed', { name: bank.name })} onClose={props.onClose}>
      <WebView style={classes('wica-share')}>
        <Choice
          label={t('people:withWhom')}
          labelHidden
          options={[
            { value: 'person', label: t('people:aPerson') },
            { value: 'link', label: t('people:aLink') },
          ]}
          value={way}
          onChange={setWay}
        />
        {way === 'person' ? (
          <LendTo {...props} />
        ) : access.links.length > 0 ? (
          access.links.map((link) => (
            <BankLink key={link.id} bank={bank} link={link} reload={props.reload} />
          ))
        ) : (
          <LendByLink {...props} />
        )}
      </WebView>
    </Dialog>
  )
}

function LendTo(props: Parameters<typeof ShareBank>[0]) {
  const t = useWords()
  const { bank, access } = props
  const client = useWicaClient()
  const notice = useNotice()
  const people = usePeople()
  const busy = useBusy()
  const [typed, setTyped] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const username = usernameIn(typed)
  const has = new Set(
    access.access.flatMap(({ with: it, link }) =>
      it.kind === 'person' && link === undefined ? [it.id] : [],
    ),
  )
  const known = people.contacts.filter(({ id }) => !has.has(id))
  const contact = people.contacts.find((it) => it.username === username)
  const called = contact === undefined ? `@${username}` : firstNameOf(contact)
  const already = contact !== undefined && has.has(contact.id)
  const who = username === '' ? t('spending:they') : called
  const share = () =>
    void busy.run('share', async () => {
      if (username === '' || already) return
      setFailure(null)
      const given = await client.giveAccess('bank', bank.id, {
        with: { kind: 'person', id: contact?.id ?? `@${username}` },
        level: 'use',
      })
      if (!given.ok) return setFailure(nobodyWords(given.failure, username))
      notice({
        text:
          given.value === undefined
            ? t('spending:canSpend', { name: called, bank: bank.name })
            : t('people:askedOpens', { name: called, room: bank.name }),
      })
      await props.reload()
      props.onClose()
    })
  return (
    <>
      {known.length === 0 ? null : (
        <Faces
          people={known}
          chosen={new Set(contact === undefined ? [] : [contact.id])}
          label={t('people:peopleYouKnow')}
          onChoose={(person) => {
            setFailure(null)
            setTyped(person.id === contact?.id ? '' : `@${person.username ?? ''}`)
          }}
        />
      )}
      <TextInput
        label={known.length === 0 ? t('people:theirUsername') : t('people:orTheirUsername')}
        placeholder={t('people:exampleUsername')}
        value={typed}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => {
          setTyped(event.target.value)
          setFailure(null)
        }}
        error={already ? t('spending:canAlready', { name: called }) : (failure ?? undefined)}
        {...submitOnEnter(share)}
      />
      <Help>
        {bank.perPerson === null
          ? t('spending:lendAll', { who, amount: amount(bank.left) })
          : t('spending:lendUpTo', { who, amount: money(bank.perPerson) })}
      </Help>
      <Row>
        <Button
          variant="primary"
          busy={busy.on('share')}
          disabled={username === '' || already}
          onClick={share}
          label={t('people:share')}
        />
      </Row>
    </>
  )
}

/** What a link lets each person spend unless its owner says otherwise. */
const EACH_BY_LINK = 1

function LendByLink(props: Parameters<typeof ShareBank>[0]) {
  const t = useWords()
  const { bank } = props
  const client = useWicaClient()
  const busy = useBusy()
  const [each, setEach] = useState(String(bank.perPerson ?? EACH_BY_LINK))
  const [failure, setFailure] = useState<string | null>(null)
  const make = () =>
    void busy.run('make', async () => {
      const most = each.trim() === '' ? null : moneyIn(each)
      if (most === null && each.trim() !== '') return setFailure(wrongAmount())
      setFailure(null)
      // The limit holds before anyone can come in.
      if (most !== bank.perPerson) {
        const changed = await client.changeBank(bank.id, { perPerson: most })
        if (!changed.ok) return setFailure(describe(changed.failure))
      }
      const made = await client.makeLink('bank', bank.id, 'use')
      if (!made.ok) return setFailure(describe(made.failure))
      await props.reload()
    })
  return (
    <>
      <P>{t('spending:lendLink')}</P>
      <TextInput
        label={t('spending:mostEach')}
        hint={t('spending:lendLinkHint', { amount: amount(bank.left) })}
        inputMode="decimal"
        value={each}
        onChange={(event) => setEach(event.target.value)}
        error={failure ?? undefined}
        {...submitOnEnter(make)}
      />
      <Row>
        <Button
          variant="primary"
          busy={busy.on('make')}
          onClick={make}
          label={t('people:makeLink')}
        />
      </Row>
    </>
  )
}
