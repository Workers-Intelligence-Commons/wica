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
import { creditAsks, money, moneyIn, useBanks, WRONG_AMOUNT } from './banks.ts'
import { CreditSheet } from './CreditSheet.tsx'
import { amount } from './words.ts'

const SPENDING: Route = { page: 'spending', of: null, bank: null }
const pageOf = (bank: string): Route => ({ page: 'spending', of: null, bank })

/** The banks on the page of spending: those of the person, and those they may spend from. */
export function Banks(props: {
  readonly guest: boolean
  /** Whether the page already shows a key; without one it offers to connect the first above. */
  readonly anyKey: boolean
}) {
  const banks = useBanks()
  const [making, setMaking] = useState(false)
  if (banks.state === 'loading') return <Skeleton lines={3} label="Reading your banks" />
  if (banks.state === 'failed')
    return <Unread onRetry={banks.reload}>{describe(banks.failure)}</Unread>
  const { value } = banks
  return (
    <>
      {value.lent.length === 0 ? null : (
        <>
          <Title>Banks you can spend from</Title>
          <Lent view={value} />
        </>
      )}
      {props.guest ? null : (
        <>
          <Title>Your banks</Title>
          <Help>
            A bank lets people you choose spend on one of your keys, up to an amount you set. They
            never see the key.
          </Help>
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
                          ? 'Its key is gone: it pays for nothing'
                          : bank.asks.length > 0
                            ? `${bank.asks.length === 1 ? 'Someone waits' : `${bank.asks.length} people wait`} for credit`
                            : `${amount(bank.spent)} spent, on ${bank.provider.name}`}
                      </WebText>
                    </WebView>
                    <WebText style={classes('wica-key-amount')}>
                      {`${amount(bank.left)} left of ${amount(bank.amount)}`}
                    </WebText>
                    <Icon name="caret-right" size={16} />
                  </Link>
                </WebView>
              ))}
            </WebView>
          )}
          {value.keys.length === 0 ? (
            <>
              <Help>
                A bank needs an API key of yours. A subscription cannot be shared, by the terms of
                its provider.
              </Help>
              {props.anyKey ? (
                <WebView style={classes('wica-start')}>
                  <LinkButton
                    look="ink"
                    to={{ page: 'settings', place: { group: 'you', section: 'models' } }}
                    label="Connect a key"
                  />
                </WebView>
              ) : null}
            </>
          ) : (
            <WebView style={classes('wica-start')}>
              <Button variant="ink" onClick={() => setMaking(true)} label="Make a bank" />
            </WebView>
          )}
          {making ? <MakeBank keys={value.keys} onClose={() => setMaking(false)} /> : null}
        </>
      )}
    </>
  )
}

function Lent({ view }: { readonly view: BanksView }) {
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
                  {`${owner === undefined ? 'Someone' : handleOf(owner)} pays${bank.asked ? ', and was asked for more' : ''}`}
                </WebText>
              </WebView>
              <WebText style={classes('wica-key-amount')}>
                {`${amount(bank.left)} left for you`}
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
  const { keys } = props
  const client = useWicaClient()
  const busy = useBusy()
  const [name, setName] = useState('Shared credit')
  const [provider, setProvider] = useState(keys[0]!.id)
  const [holds, setHolds] = useState('5')
  const [each, setEach] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const make = () =>
    void busy.run('make', async () => {
      const total = moneyIn(holds)
      const perPerson = each.trim() === '' ? null : moneyIn(each)
      if (name.trim() === '') return setFailure('Give it a name.')
      if (total === null || (each.trim() !== '' && perPerson === null))
        return setFailure(WRONG_AMOUNT)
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
    <Dialog open title="Make a bank" onClose={props.onClose}>
      <WebView style={classes('wica-share')}>
        <TextInput label="Its name" value={name} onChange={(e) => setName(e.target.value)} />
        {keys.length === 1 ? (
          <P>{`Your ${keys[0]!.name} key pays. A bank cannot be on a subscription, by the terms of its provider.`}</P>
        ) : (
          <Select
            label="The key that pays"
            hint="Only your API keys: a subscription cannot be shared, by the terms of its provider."
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            options={keys.map((key) => ({ value: key.id, label: key.name }))}
          />
        )}
        <TextInput
          label="How much may be spent, in dollars"
          hint="Nothing is set aside: it is the most that others may spend on your key."
          inputMode="decimal"
          value={holds}
          onChange={(e) => setHolds(e.target.value)}
        />
        <TextInput
          label="The most for each person, in dollars"
          hint="Leave it empty for no such limit."
          inputMode="decimal"
          value={each}
          onChange={(e) => setEach(e.target.value)}
          {...submitOnEnter(make)}
        />
        <Failure>{failure}</Failure>
        <Row>
          <Button variant="primary" busy={busy.on('make')} onClick={make} label="Make the bank" />
        </Row>
        <Help>It opens to nobody yet: you choose who next.</Help>
      </WebView>
    </Dialog>
  )
}

/** One bank: what is left, who waits, who may spend from it and who did. */
export function BankPage(props: { readonly id: string }) {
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
  const name = read.state === 'ready' ? read.value.name : 'Bank'
  const removal = useConfirm(async (bank: string) => {
    const removed = await client.removeBank(bank)
    if (removed.ok) {
      notice({ text: `${name} is removed. Nobody spends from it any more.` })
      navigate(SPENDING, { replace: true })
      void banks.reload()
    }
    return removed
  })
  const back = { to: SPENDING, label: 'Back to Spending', word: 'Spending' }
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
          <Menu label={`Actions for ${name}`}>
            {(close) => (
              <MenuRow
                icon="trash"
                label="Remove the bank"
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
          <Skeleton lines={6} label="Reading the bank" />
        ) : read.state === 'failed' ? (
          read.failure._tag === 'UnknownBank' ? (
            <Blocking
              title="No such bank"
              action={<LinkButton look="primary" to={SPENDING} label="Back to Spending" />}
            >
              It was removed, or it belongs to someone else.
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
        title={`Remove ${name}`}
        action="Remove the bank"
        question={`Remove ${name}? Nobody spends from it any more, and work under way stops at once. What was spent stays on your page.`}
      />
    </Room>
  )
}

function Bank(props: {
  readonly bank: BankPageView
  readonly access: SharedAccessView
  readonly reload: () => Promise<void>
}) {
  const { bank, access, reload } = props
  const [sharing, setSharing] = useState(false)
  const asks = creditAsks({ banks: [bank], lent: [], keys: [], people: bank.people })
  const nobody = access.access.length === 0 && access.links.length === 0
  return (
    <>
      <WebView style={classes('wica-spent-total')}>
        <WebText role="heading" aria-level={2} style={classes('wica-spent-amount')}>
          {amount(bank.left)}
        </WebText>
        <WebText style={classes('wica-spent-what')}>
          {`left of ${amount(bank.amount)}, on your ${bank.provider.name} key${bank.held > 0 ? `. Replies under way hold up to ${amount(bank.held)} of it` : ''}`}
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
            <WebText style={classes('wica-tape')}>Its key is gone</WebText>
            <WebText style={classes('wica-result-text')}>
              {`This bank pays for nothing until your ${bank.provider.name} key is connected again.`}
            </WebText>
            <LinkButton
              look="primary"
              to={{ page: 'settings', place: { group: 'you', section: 'models' } }}
              label="Connect the key"
            />
          </WebView>
        </WebView>
      )}
      {asks.map((asked, i) => (
        <WebView key={asked.ask.person} style={classes('wica-focal')}>
          <CreditSheet asked={asked} onBank second={i > 0 || !bank.works} onDone={reload} />
        </WebView>
      ))}
      <Title>Who can spend from it</Title>
      {nobody ? <Help>Nobody yet. Share it with someone, or make a link to it.</Help> : null}
      <Spenders bank={bank} access={access} reload={reload} />
      <WebView style={classes('wica-start')}>
        <Button
          variant={asks.length === 0 && bank.works && nobody ? 'primary' : 'ink'}
          onClick={() => setSharing(true)}
          label="Share this bank"
        />
      </WebView>
      <Title>Who spent what</Title>
      {bank.spenders.length === 0 ? (
        <Help>
          Nobody spent anything yet. You will see how much each one spent, never what they wrote.
        </Help>
      ) : (
        <WebView role="list" style={classes('wica-members')}>
          {bank.spenders.map((it) => {
            const person = bank.people.find(({ id }) => id === it.person)
            return (
              <WebView key={it.person ?? 'erased'} role="listitem" style={classes('wica-member')}>
                {person === undefined ? null : <Face person={person} size={34} />}
                <WebView style={classes('wica-member-name')}>
                  <WebText style={classes('wica-strong')}>
                    {it.person === null ? 'Someone who was erased' : (person?.name ?? 'Someone')}
                  </WebText>
                  <WebText style={classes('wica-handle')}>
                    {`${it.calls === 1 ? '1 reply' : `${it.calls.toLocaleString('en-US')} replies`}${it.extra > 0 ? `, and ${money(it.extra)} more than the others` : ''}`}
                  </WebText>
                </WebView>
                <WebText style={classes('wica-key-cost')}>{amount(it.spent)}</WebText>
              </WebView>
            )
          })}
        </WebView>
      )}
      <Title>How much it holds</Title>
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
          ? { text: `${firstNameOf(person)} can no longer spend from ${bank.name}.` }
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
              name: 'Someone',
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
                        ? 'has no account yet'
                        : `@${person.username}`
                      : 'came by a link'}
                  </WebText>
                </WebView>
                <Button
                  variant="quiet"
                  busy={busy.on(id)}
                  onClick={() => take(person)}
                  label="Remove"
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
  const { bank, link, reload } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const [copied, setCopied] = useState(false)
  const address = addressOf(link)
  return (
    <WebView style={classes('wica-share-part')}>
      <WebText role="heading" aria-level={3} style={classes('wica-share-title')}>
        A link to it is open
      </WebText>
      <WebText style={classes('wica-address')} selectable>
        {address}
      </WebText>
      <Help>
        {`Whoever opens it gets Wicamarades of their own, without an account, and your key pays${bank.perPerson === null ? '' : ` up to ${money(bank.perPerson)} for each of them`}. ${link.people === 0 ? 'Nobody came by it yet.' : link.people === 1 ? 'One person came by it.' : `${link.people} people came by it.`} Closing it stops at once what they spend.`}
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
          label={copied ? 'Copied' : 'Copy the link'}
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
          label="Close the link"
        />
      </Row>
    </WebView>
  )
}

/** Puts more in it: what was put in last, in one press. */
function AddCredit(props: { readonly bank: BankPageView; readonly reload: () => Promise<void> }) {
  const { bank } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const [typed, setTyped] = useState(String(bank.step))
  const [failure, setFailure] = useState<string | null>(null)
  const add = () =>
    void busy.run('add', async () => {
      const more = moneyIn(typed)
      if (more === null) return setFailure(WRONG_AMOUNT)
      setFailure(null)
      const added = await client.creditBank(bank.id, more)
      if (!added.ok) return setFailure(describe(added.failure))
      notice({ text: `${money(more)} added to ${bank.name}.` })
      await props.reload()
    })
  return (
    <WebView style={classes('wica-ask-contact')}>
      <TextInput
        label="Add credit, in dollars"
        hint={`${money(bank.amount)} was put in it so far, and ${amount(bank.spent)} spent.`}
        inputMode="decimal"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        error={failure ?? undefined}
        {...submitOnEnter(add)}
      />
      <Button variant="ink" busy={busy.on('add')} onClick={add} label="Add credit" />
    </WebView>
  )
}

/** The most each person may spend of it. */
function EachPerson(props: { readonly bank: BankPageView; readonly reload: () => Promise<void> }) {
  const { bank } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const [typed, setTyped] = useState(bank.perPerson === null ? '' : String(bank.perPerson))
  const [failure, setFailure] = useState<string | null>(null)
  const save = () =>
    void busy.run('save', async () => {
      const most = typed.trim() === '' ? null : moneyIn(typed)
      if (most === null && typed.trim() !== '') return setFailure(WRONG_AMOUNT)
      setFailure(null)
      const changed = await client.changeBank(bank.id, { perPerson: most })
      if (!changed.ok) return setFailure(describe(changed.failure))
      notice({
        text:
          most === null
            ? 'Each person may spend all that is in it.'
            : `Each person may spend ${money(most)} of it.`,
      })
      await props.reload()
    })
  return (
    <WebView style={classes('wica-ask-contact')}>
      <TextInput
        label="The most for each person, in dollars"
        hint="Leave it empty for no such limit. It counts what they already spent."
        inputMode="decimal"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        error={failure ?? undefined}
        {...submitOnEnter(save)}
      />
      <Button variant="ink" busy={busy.on('save')} onClick={save} label="Save" />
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
  const { bank, access } = props
  const [way, setWay] = useState<'person' | 'link'>('person')
  return (
    <Dialog open title={`Share ${bank.name}`} onClose={props.onClose}>
      <WebView style={classes('wica-share')}>
        <Choice
          label="With whom"
          labelHidden
          options={[
            { value: 'person', label: 'A person' },
            { value: 'link', label: 'A link' },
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
            ? `${called} can spend from ${bank.name}.`
            : `${called} was asked. ${bank.name} opens for them once they accept.`,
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
          label="People you know"
          onChoose={(person) => {
            setFailure(null)
            setTyped(person.id === contact?.id ? '' : `@${person.username ?? ''}`)
          }}
        />
      )}
      <TextInput
        label={known.length === 0 ? 'Their username' : 'Or their username'}
        placeholder="@sam"
        value={typed}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => {
          setTyped(event.target.value)
          setFailure(null)
        }}
        error={already ? `${called} can already spend from it.` : (failure ?? undefined)}
        {...submitOnEnter(share)}
      />
      <Help>
        {`${username === '' ? 'They' : called} can spend ${bank.perPerson === null ? `all of the ${amount(bank.left)} left in it` : `up to ${money(bank.perPerson)} of it`} on your key, with their own Wicamarades. They never see the key, and you never see what they write.`}
      </Help>
      <Row>
        <Button
          variant="primary"
          busy={busy.on('share')}
          disabled={username === '' || already}
          onClick={share}
          label="Share"
        />
      </Row>
    </>
  )
}

/** What a link lets each person spend unless its owner says otherwise. */
const EACH_BY_LINK = 1

function LendByLink(props: Parameters<typeof ShareBank>[0]) {
  const { bank } = props
  const client = useWicaClient()
  const busy = useBusy()
  const [each, setEach] = useState(String(bank.perPerson ?? EACH_BY_LINK))
  const [failure, setFailure] = useState<string | null>(null)
  const make = () =>
    void busy.run('make', async () => {
      const most = each.trim() === '' ? null : moneyIn(each)
      if (most === null && each.trim() !== '') return setFailure(WRONG_AMOUNT)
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
      <P>
        Whoever opens it needs no account and no key: they get Wicamarades of their own, and your
        key pays.
      </P>
      <TextInput
        label="The most for each person, in dollars"
        hint={`It holds for everyone who has this bank. All of them together spend no more than the ${amount(bank.left)} left in it. Leave it empty for no such limit.`}
        inputMode="decimal"
        value={each}
        onChange={(event) => setEach(event.target.value)}
        error={failure ?? undefined}
        {...submitOnEnter(make)}
      />
      <Row>
        <Button variant="primary" busy={busy.on('make')} onClick={make} label="Make the link" />
      </Row>
    </>
  )
}
