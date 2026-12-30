// The window that shares a Wicamarade or a channel (ADR 0085, 0087): with a person, in one press
// among the contacts or by their exact username, or by a link; how far; what the other one can
// then read and do, said before; and who already has it.

import type { ClientFailure, ClientResult } from '@workers-intelligence-commons/wica-client'
import {
  type AccessView,
  type MembersView,
  type PersonView,
  type RoomLinkView,
  type SharedAccessView,
  type ShareLevel,
} from '@workers-intelligence-commons/wica-client/api'
import {
  useAround,
  useModelAccess,
  useModels,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Dialog,
  Select,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { Pressable } from 'react-native'
import { modelOf } from '../composer/choice.ts'
import { dayWords } from '../conversation/shore-words.ts'
import { describe } from '../failures.ts'
import { say, useWords } from '../language/i18n.ts'
import { pathOf } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { useBusy } from '../ui/busy.ts'
import { Choice, Failure, Help, P, Row, submitOnEnter, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { Face, NameOf } from './Face.tsx'
import { useBanks } from '../spending/banks.ts'
import { PaysForOthers } from '../spending/Payer.tsx'
import { sharingWords } from './sharing.ts'
import { useStanding } from './standing.ts'
import { firstNameOf, useAlone, usePeople } from './people.ts'

export type Shareable = {
  readonly kind: 'agent' | 'channel'
  readonly id: string
  readonly name: string
  readonly organizationId: string | null
  /** The model of the Wicamarade, whose access pays; left out for a channel. */
  readonly model?: string | null
}

/** How far something is shared, the narrowest first. */
export const LEVELS = ['see', 'use', 'manage'] as const

/** A level in words: its name, and what it lets someone do. */
const levelWords = (level: ShareLevel) =>
  ({
    see: {
      name: say('people:levelSee'),
      agent: say('people:seeAgent'),
      channel: say('people:seeChannel'),
    },
    use: {
      name: say('people:levelUse'),
      agent: say('people:useAgent'),
      channel: say('people:useChannel'),
    },
    manage: {
      name: say('people:levelManage'),
      agent: say('people:manageAgent'),
      channel: say('people:manageChannel'),
    },
  })[level]
export const levelOptions = () =>
  LEVELS.map((level) => ({ value: level, label: levelWords(level).name }))

/** The username in what someone typed, with or without its `@`. */
export const usernameIn = (typed: string) => typed.trim().replace(/^@+/u, '').toLocaleLowerCase()

/** Why an action on someone named by their username failed. */
export const nobodyWords = (failure: ClientFailure, username: string) =>
  failure._tag === 'UnknownPerson' || failure._tag === 'NotFound'
    ? say('people:nobodyCalled', { username })
    : failure._tag === 'TooManyTries'
      ? (failure.reason ?? say('people:manyNames'))
      : failure._tag === 'InvalidRequest'
        ? (failure.reason ?? describe(failure))
        : describe(failure)

/** The levels, as sheets of the same size: a press takes one. */
function Levels(props: {
  readonly kind: Shareable['kind']
  readonly levels: readonly ShareLevel[]
  readonly value: ShareLevel
  readonly onChange: (level: ShareLevel) => void
}) {
  const t = useWords()
  const move = (event: { key: string; preventDefault(): void; currentTarget: unknown }) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (by === undefined) return
    event.preventDefault()
    const { levels } = props
    const at = (levels.indexOf(props.value) + by + levels.length) % levels.length
    props.onChange(levels[at]!)
    const radios = (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(
      '[role="radio"]',
    )
    radios[at]?.focus()
  }
  return (
    <WebView
      role="radiogroup"
      aria-label={t('people:whatYouAllow')}
      style={classes(`wica-levels wica-levels-${props.levels.length}`)}
      onKeyDown={(event) => move(event as unknown as Parameters<typeof move>[0])}
    >
      {props.levels.map((level) => {
        const on = level === props.value
        return (
          <Pressable
            key={level}
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onPress={() => props.onChange(level)}
            style={classes(`wica-level wic-focus${on ? ' wica-level-on' : ''}`)}
          >
            <WebText style={classes('wica-level-name')}>
              {on ? <WebText aria-hidden>■ </WebText> : null}
              {levelWords(level).name}
            </WebText>
            <WebText style={classes('wica-level-what')}>{levelWords(level)[props.kind]}</WebText>
          </Pressable>
        )
      })}
    </WebView>
  )
}

/** People to press, each with their face. */
export function Faces(props: {
  readonly people: readonly PersonView[]
  readonly chosen?: ReadonlySet<string>
  readonly label: string
  readonly disabled?: boolean
  readonly onChoose: (person: PersonView) => void
}) {
  return (
    <WebView role="group" aria-label={props.label} style={classes('wica-chips')}>
      {props.people.map((person) => {
        const on = props.chosen?.has(person.id)
        // Two of one first name are told apart by the whole of it.
        const twin = props.people.some(
          (other) => other.id !== person.id && firstNameOf(other) === firstNameOf(person),
        )
        return (
          <Pressable
            key={person.id}
            role="button"
            {...(on === undefined ? {} : { 'aria-pressed': on })}
            aria-label={
              person.username === null ? person.name : `${person.name}, @${person.username}`
            }
            disabled={props.disabled === true}
            onPress={() => props.onChoose(person)}
            style={classes(`wica-name-chip wic-focus${on ? ' wica-name-chip-on' : ''}`)}
          >
            <Face person={person} size={28} />
            <WebText style={classes('wica-chip-name')}>
              {twin ? person.name : firstNameOf(person)}
            </WebText>
          </Pressable>
        )
      })}
    </WebView>
  )
}

export const Part = (props: { readonly title: string; readonly children: ReactNode }) => (
  <WebView style={classes('wica-share-part')}>
    <WebText role="heading" aria-level={3} style={classes('wica-share-title')}>
      {props.title}
    </WebText>
    {props.children}
  </WebView>
)

/**
 * What pays when the others talk to it: a bank or the person's own access, chosen for a room of
 * theirs (ADR 0089), and only said for one that somebody else pays for.
 */
function Pays(props: {
  readonly shared: Shareable
  readonly bank: string | null
  readonly onBank: (bank: string | null) => void
}) {
  const t = useWords()
  const { shared } = props
  const pays = usePays(shared)
  const { owner } = useStanding(shared.id)
  if (pays === null) return null
  return (
    <Part title={t('people:whatPays')}>
      {owner !== null || shared.organizationId !== null ? (
        <P>{pays.words}</P>
      ) : (
        <PaysForOthers
          words={pays.words}
          provider={pays.provider}
          value={props.bank}
          onChange={props.onBank}
        />
      )}
    </Part>
  )
}

function usePays(shared: Shareable): { readonly words: string; readonly provider?: string } | null {
  const t = useWords()
  const models = useModels(shared.organizationId ?? undefined)
  const access = useModelAccess()
  if (shared.kind === 'channel') return { words: t('people:paysChannel') }
  if (models.state !== 'ready') return null
  const model = modelOf(models.value, shared.model ?? null)
  if (model === undefined || model.access === null) return null
  const provider =
    access.state === 'ready'
      ? access.value.providers.find(({ id }) => id === model.provider.id)
      : undefined
  const subscription =
    provider?.connection?.kind === 'sign-in' && provider.signIn?.subscription === true
  const named = { provider: model.provider.name }
  const words =
    model.access === 'organization'
      ? t('people:paysOrganization', named)
      : model.access === 'instance'
        ? t('people:paysInstance', named)
        : model.access === 'shared'
          ? t('people:paysShared', named)
          : access.state !== 'ready'
            ? null
            : subscription
              ? t('people:paysSubscription', named)
              : t('people:paysKey', named)
  return words === null ? null : { words, provider: model.provider.id }
}

export function ShareWindow(props: {
  readonly shared: Shareable
  readonly open: boolean
  /** Someone already chosen, when the window opens from their page. */
  readonly person?: PersonView
  readonly onClose: () => void
}) {
  const t = useWords()
  const alone = useAlone()
  return (
    <Dialog
      title={t('people:shareNamed', { name: props.shared.name })}
      open={props.open}
      onClose={props.onClose}
    >
      {!props.open ? null : alone ? <P>{t('people:shareAlone')}</P> : <Sharing {...props} />}
    </Dialog>
  )
}

function Sharing(props: Parameters<typeof ShareWindow>[0]) {
  const t = useWords()
  const { shared } = props
  const access = useResource((client) => client.access(shared.kind, shared.id), shared.id)
  const [way, setWay] = useState<'person' | 'link'>('person')
  const changed = useAround().reload
  if (access.state === 'loading') return <Skeleton lines={6} label={t('people:accessLoading')} />
  if (access.state === 'failed')
    return <Unread onRetry={access.reload}>{describe(access.failure)}</Unread>
  const reload = async () => {
    await Promise.all([access.reload(), changed()])
  }
  const pass = { ...props, access: access.value, reload }
  return (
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
      {way === 'person' ? <WithPerson {...pass} /> : <ByLink {...pass} />}
      <AlreadyIn {...pass} />
      <Help>
        {shared.kind === 'agent' ? t('people:allSharedAgent') : t('people:allSharedChannel')}
      </Help>
    </WebView>
  )
}

type Shown = {
  readonly shared: Shareable
  readonly person?: PersonView
  readonly access: SharedAccessView
  readonly reload: () => Promise<void>
  readonly onClose: () => void
}

/** The accesses given by name, one for each, the widest first given. */
const namedIn = ({ access }: SharedAccessView): readonly AccessView[] => {
  const found = new Map<string, AccessView>()
  for (const it of access) {
    if (it.link !== undefined) continue
    const key = JSON.stringify(it.with)
    const kept = found.get(key)
    if (kept === undefined || LEVELS.indexOf(kept.level) < LEVELS.indexOf(it.level))
      found.set(key, it)
  }
  return [...found.values()]
}

/** Those who have it by a link alone, one row for each, the last to come first. */
const cameByLink = (view: SharedAccessView): readonly AccessView[] => {
  const byId = new Map<string, AccessView>()
  for (const it of view.access)
    if (it.link !== undefined && it.with.kind === 'person' && !has(view, it.with.id))
      byId.set(it.with.id, it)
  return [...byId.values()].toSorted((a, b) => b.since.localeCompare(a.since))
}

const has = (access: SharedAccessView, id: string) =>
  namedIn(access).some((it) => it.with.kind === 'person' && it.with.id === id)

const Says = (props: { readonly children: string }) => (
  <WebText role="status" style={classes('wica-says')}>
    {props.children}
  </WebText>
)

function WithPerson(props: Shown) {
  const t = useWords()
  const { shared, access } = props
  const client = useWicaClient()
  const notice = useNotice()
  const people = usePeople()
  const busy = useBusy()
  const [chosen, setChosen] = useState<PersonView | null>(props.person ?? null)
  const [typed, setTyped] = useState(props.person?.username ? `@${props.person.username}` : '')
  const [level, setLevel] = useState<ShareLevel>('use')
  const [bank, setBank] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const username = usernameIn(typed)
  const contact = people.contacts.find((it) => it.username === username)
  const who = chosen ?? contact ?? null
  const members = useMembers(shared.organizationId)
  const known = new Map(
    [...people.contacts, ...members]
      .filter(({ id }) => id !== people.me?.id && !people.blocked.has(id) && !has(access, id))
      .map((person) => [person.id, person]),
  )
  const already = who !== null && has(access, who.id)
  const direct =
    who !== null && (people.contacts.some(({ id }) => id === who.id) || members.includes(who))
  const called =
    who === null ? (username === '' ? t('people:thisPerson') : `@${username}`) : firstNameOf(who)
  const nobody = who === null && username === ''
  const share = () =>
    busy.run('share', async () => {
      if (nobody || already) return
      setFailure(null)
      const to = { kind: 'person', id: who?.id ?? `@${username}` } as const
      const given = await client.giveAccess(shared.kind, shared.id, {
        with: to,
        level,
        ...(bank === null || level === 'see' ? {} : { bank }),
      })
      if (!given.ok) return setFailure(nobodyWords(given.failure, username))
      const asked = given.value !== undefined
      notice({
        text: asked
          ? t('people:askedOpens', { name: called, room: shared.name })
          : t('people:nowIn', { name: called, room: shared.name }),
        ...(asked
          ? {}
          : {
              action: {
                label: t('common:undo'),
                run: async () => {
                  const taken = await client.takeAccess(shared.kind, shared.id, { with: to })
                  if (!taken.ok) notice({ text: describe(taken.failure), warn: true })
                  await props.reload()
                },
              },
            }),
      })
      void props.reload()
      props.onClose()
    })
  return (
    <>
      <WebView style={classes('wica-share-part')}>
        {known.size === 0 ? null : (
          <Faces
            people={[...known.values()].toSorted((a, b) => a.name.localeCompare(b.name))}
            chosen={new Set(who === null ? [] : [who.id])}
            label={t('people:peopleYouKnow')}
            onChoose={(person) => {
              const off = who?.id === person.id
              setFailure(null)
              setChosen(off ? null : person)
              setTyped(off || person.username === null ? '' : `@${person.username}`)
            }}
          />
        )}
        <TextInput
          label={known.size === 0 ? t('people:theirUsername') : t('people:orTheirUsername')}
          placeholder={t('people:exampleUsername')}
          value={typed}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.target.value)
            setChosen(null)
            setFailure(null)
          }}
          error={
            already
              ? t('people:alreadyIn', { name: called, room: shared.name })
              : (failure ?? undefined)
          }
          {...submitOnEnter(() => void share())}
        />
        {nobody || direct ? null : <Help>{t('people:notYourContact', { name: called })}</Help>}
      </WebView>
      <Part title={t('people:whatYouAllow')}>
        <Levels kind={shared.kind} levels={LEVELS} value={level} onChange={setLevel} />
      </Part>
      {level === 'see' ? null : <Pays shared={shared} bank={bank} onBank={setBank} />}
      <WebView style={classes('wica-share-act')}>
        <Says>{sharingWords(called, shared.name, level, access.reach)}</Says>
        <WebView style={classes('wica-share-button')}>
          <Button
            variant="primary"
            busy={busy.on('share')}
            disabled={nobody || already}
            onClick={() => void share()}
            label={
              nobody
                ? t('people:share')
                : direct
                  ? t('people:shareWith', { name: called })
                  : t('people:sendRequest')
            }
          />
        </WebView>
      </WebView>
    </>
  )
}

/** The members of the organization the room is for, but the person. */
function useMembers(organizationId: string | null): readonly PersonView[] {
  const read = useResource(
    async (client): ClientResult<MembersView | null> =>
      organizationId === null ? { ok: true, value: null } : client.organization(organizationId),
    organizationId ?? '',
    'members-to-share',
  )
  return read.state === 'ready' && read.value !== null
    ? read.value.members.map(({ personId, name }) => ({ id: personId, name, username: null }))
    : []
}

/** The address of a link, which whoever has it opens. */
export const addressOf = (link: RoomLinkView) =>
  `${typeof location === 'undefined' ? '' : location.origin}${pathOf({ page: 'link' })}#${link.token}`

function ByLink(props: Shown) {
  const t = useWords()
  const { shared, access } = props
  const { owner } = useStanding(shared.id)
  const client = useWicaClient()
  const busy = useBusy()
  const [level, setLevel] = useState<'see' | 'use'>('use')
  const [bank, setBank] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [making, setMaking] = useState(false)
  const run = (key: string, act: () => ReturnType<typeof client.closeLink>) =>
    busy.run(key, async () => {
      setFailure(null)
      const done = await act()
      if (!done.ok) return setFailure(describe(done.failure))
      setMaking(false)
      await props.reload()
    })
  const { links } = access
  return (
    <>
      {links.map((link) => (
        <OpenLink
          key={link.id}
          link={link}
          shared={shared}
          access={access}
          busy={busy.on(link.id)}
          onClose={() => void run(link.id, () => client.closeLink(shared.kind, shared.id, link.id))}
        />
      ))}
      {links.length > 0 && !making ? (
        <>
          <Failure>{failure}</Failure>
          <Row>
            <Button
              variant="quiet"
              onClick={() => setMaking(true)}
              label={t('people:anotherLink')}
            />
          </Row>
        </>
      ) : (
        <>
          <P>{t('people:linkExplained')}</P>
          {shared.kind === 'agent' && owner === null ? (
            <Help>{t('people:linkIsNotCopy')}</Help>
          ) : null}
          <Part title={t('people:whatYouAllow')}>
            <Levels
              kind={shared.kind}
              levels={['see', 'use']}
              value={level}
              onChange={(next) => setLevel(next === 'see' ? 'see' : 'use')}
            />
          </Part>
          {level === 'see' ? null : (
            <>
              <Pays shared={shared} bank={bank} onBank={setBank} />
              <Help>{t('people:linkLimits')}</Help>
            </>
          )}
          <Failure>{failure}</Failure>
          <WebView style={classes('wica-share-act')}>
            <Says>{sharingWords(t('people:anyone'), shared.name, level, access.reach)}</Says>
            <WebView style={classes('wica-share-button')}>
              <Button
                variant="primary"
                busy={busy.on('make')}
                onClick={() =>
                  void run('make', async () => {
                    const made = await client.makeLink(
                      shared.kind,
                      shared.id,
                      level,
                      bank === null || level === 'see' ? undefined : bank,
                    )
                    return made.ok ? { ok: true, value: undefined } : made
                  })
                }
                label={t('people:makeLink')}
              />
            </WebView>
          </WebView>
        </>
      )}
    </>
  )
}

function OpenLink(props: {
  readonly link: RoomLinkView
  readonly shared: Shareable
  readonly access: SharedAccessView
  readonly busy: boolean
  readonly onClose: () => void
}) {
  const t = useWords()
  const { link, shared } = props
  const [copied, setCopied] = useState(false)
  const address = addressOf(link)
  const paid = useBankWords(link.bank)
  const came = link.people === 0 ? t('people:nobodyCame') : t('people:came', { count: link.people })
  return (
    <Part title={link.level === 'see' ? t('people:linkReadOpen') : t('people:linkOpen')}>
      <WebText style={classes('wica-address')} selectable>
        {address}
      </WebText>
      <Help>
        {`${sharingWords(t('people:anyone'), shared.name, link.level, props.access.reach)}${paid} ${came} ${t('people:closingEnds')}`}
      </Help>
      <Row>
        <Button
          variant="primary"
          onClick={() =>
            void navigator.clipboard?.writeText(address).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
          label={copied ? t('people:copied') : t('people:copyLink')}
        />
        <Button
          variant="ink"
          busy={props.busy}
          onClick={props.onClose}
          label={t('people:closeLink')}
        />
      </Row>
    </Part>
  )
}

/** Which bank pays for what someone asks, as a sentence after the others; nothing for a key. */
function useBankWords(bank: string | null | undefined): string {
  const t = useWords()
  const name = useBankNames()(bank)
  return bank === undefined
    ? ''
    : name === null
      ? ` ${t('people:bankGonePaid')}`
      : ` ${t('people:bankPays', { bank: name })}`
}
/** The name of a bank of the person, `null` for one that is gone. */
function useBankNames() {
  const banks = useBanks()
  return (id: string | null | undefined): string | null =>
    (banks.state === 'ready' && banks.value.banks.find((it) => it.id === id)?.name) || null
}

/** Who has it, by name and by a link: how much they may do, and the way to take it back. */
export function AlreadyIn(props: Pick<Shown, 'shared' | 'access' | 'reload'>) {
  const t = useWords()
  const { shared, access } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const people = usePeople()
  const bankName = useBankNames()
  const named = namedIn(access)
  const came = cameByLink(access)
  const set = (it: AccessView, level: ShareLevel | null) =>
    busy.run(JSON.stringify(it.with), async () => {
      const done =
        level === null
          ? await client.takeAccess(shared.kind, shared.id, { with: it.with })
          : // What another one gave does not narrow by a second access beside it.
            await (async () => {
              if (LEVELS.indexOf(level) < LEVELS.indexOf(it.level)) {
                const taken = await client.takeAccess(shared.kind, shared.id, { with: it.with })
                if (!taken.ok) return taken
              }
              return client.giveAccess(shared.kind, shared.id, {
                with: it.with,
                level,
                ...(it.bank == null ? {} : { bank: it.bank }),
              })
            })()
      if (!done.ok) notice({ text: describe(done.failure), warn: true })
      else if (level === null)
        notice({
          text: t('people:canNoLonger', { name: nameOf(it), room: shared.name }),
          action: { label: t('common:undo'), run: () => set(it, it.level) },
        })
      await props.reload()
    })
  const personIn = (it: AccessView): PersonView | null =>
    it.with.kind !== 'person'
      ? null
      : (access.people.find(({ id }) => id === (it.with as { id: string }).id) ??
        people.personOf(it.with.id))
  const nameOf = (it: AccessView) => {
    const person = personIn(it)
    return person !== null
      ? person.name
      : it.with.kind === 'everyone'
        ? t('people:everyoneHere')
        : t('people:theOrganization')
  }
  const paidBy = (bank: string | null) =>
    bank === null ? t('people:paidByGone') : t('people:paidBy', { bank })
  const remove = (it: AccessView) =>
    busy.run(JSON.stringify(it.with), async () => {
      const done = await client.takeAccess(shared.kind, shared.id, { with: it.with })
      notice(
        done.ok
          ? { text: t('people:canNoLonger', { name: nameOf(it), room: shared.name }) }
          : { text: describe(done.failure), warn: true },
      )
      await props.reload()
    })
  const byName =
    named.length === 0 ? null : (
      <Part title={t('people:alreadyInIt')}>
        <WebView role="list" style={classes('wica-members')}>
          {named.map((it) => {
            const person = personIn(it)
            return (
              <WebView key={JSON.stringify(it.with)} role="listitem" style={classes('wica-member')}>
                {person === null ? null : <Face person={person} size={34} />}
                {person === null ? (
                  <WebView style={classes('wica-member-name')}>
                    <WebText style={classes('wica-strong')}>{nameOf(it)}</WebText>
                  </WebView>
                ) : (
                  <NameOf
                    person={person}
                    {...(it.bank === undefined ? {} : { says: paidBy(bankName(it.bank)) })}
                  />
                )}
                <Select
                  label={t('people:whatCan', { name: nameOf(it) })}
                  className="wica-bare-field"
                  value={it.level}
                  disabled={busy.on(JSON.stringify(it.with))}
                  onChange={(event) => void set(it, event.target.value as ShareLevel)}
                  options={levelOptions()}
                />
                <Button
                  variant="quiet"
                  onClick={() => void set(it, null)}
                  label={t('people:remove')}
                />
              </WebView>
            )
          })}
        </WebView>
      </Part>
    )
  const noReturn =
    access.links.length === 0 || named.length + came.length === 0 ? null : (
      <Help>{t('people:noReturn')}</Help>
    )
  if (came.length === 0)
    return (
      <>
        {byName}
        {noReturn}
      </>
    )
  return (
    <>
      {byName}
      <Part title={t('people:cameByLink')}>
        <WebView role="list" style={classes('wica-members')}>
          {came.map((it) => {
            const person = personIn(it)
            return person === null ? null : (
              <WebView key={person.id} role="listitem" style={classes('wica-member')}>
                <Face person={person} size={34} />
                <WebView style={classes('wica-member-name')}>
                  <WebText style={classes('wica-strong')}>{person.name}</WebText>
                  <WebText style={classes('wica-handle')}>
                    {person.username === null
                      ? t('people:cameOn', { date: dayWords(new Date(it.since)) })
                      : t('people:cameOnNamed', {
                          handle: `@${person.username}`,
                          date: dayWords(new Date(it.since)),
                        })}
                  </WebText>
                </WebView>
                <Button
                  variant="quiet"
                  busy={busy.on(JSON.stringify(it.with))}
                  onClick={() => void remove(it)}
                  label={t('people:remove')}
                />
              </WebView>
            )
          })}
        </WebView>
      </Part>
      {noReturn}
    </>
  )
}
