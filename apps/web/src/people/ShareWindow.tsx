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
  sharingWords,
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
import { pathOf } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { useBusy } from '../ui/busy.ts'
import { Choice, Failure, Help, P, Row, submitOnEnter, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { Face, NameOf } from './Face.tsx'
import { useBanks } from '../spending/banks.ts'
import { PaysForOthers } from '../spending/Payer.tsx'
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

export const LEVELS: Readonly<
  Record<ShareLevel, { readonly name: string; readonly agent: string; readonly channel: string }>
> = {
  see: { name: 'See', agent: 'Reads it, all of it.', channel: 'Reads it, all of it.' },
  use: {
    name: 'Use',
    agent: 'Reads it and talks to it.',
    channel: 'Reads it and writes there.',
  },
  manage: {
    name: 'Manage',
    agent: 'Changes it and shares it too.',
    channel: 'Changes it and shares it too.',
  },
}
const ORDER = ['see', 'use', 'manage'] as const
export const LEVEL_OPTIONS = ORDER.map((level) => ({ value: level, label: LEVELS[level].name }))

/** The username in what someone typed, with or without its `@`. */
export const usernameIn = (typed: string) => typed.trim().replace(/^@+/u, '').toLocaleLowerCase()

/** Why an action on someone named by their username failed. */
export const nobodyWords = (failure: ClientFailure, username: string) =>
  failure._tag === 'UnknownPerson' || failure._tag === 'NotFound'
    ? `Nobody you can reach is called @${username}. Check how it is written.`
    : failure._tag === 'TooManyTries'
      ? (failure.reason ?? 'That is a lot of names in a short time. Try again later.')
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
      aria-label="What you allow"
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
              {LEVELS[level].name}
            </WebText>
            <WebText style={classes('wica-level-what')}>{LEVELS[level][props.kind]}</WebText>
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
  const { shared } = props
  const pays = usePays(shared)
  const { owner } = useStanding(shared.id)
  if (pays === null) return null
  return (
    <Part title="What pays when they talk to it">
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
  const models = useModels(shared.organizationId ?? undefined)
  const access = useModelAccess()
  if (shared.kind === 'channel')
    return { words: 'Each Wicamarade is paid for by whoever brought it here.' }
  if (models.state !== 'ready') return null
  const model = modelOf(models.value, shared.model ?? null)
  if (model === undefined || model.access === null) return null
  const provider =
    access.state === 'ready'
      ? access.value.providers.find(({ id }) => id === model.provider.id)
      : undefined
  const subscription =
    provider?.connection?.kind === 'sign-in' && provider.signIn?.subscription === true
  const words =
    model.access === 'organization'
      ? 'The organization’s access'
      : model.access === 'instance'
        ? 'This Wica’s access'
        : model.access === 'shared'
          ? 'The access shared with you'
          : access.state !== 'ready'
            ? null
            : subscription
              ? 'My subscription'
              : 'My key'
  return words === null
    ? null
    : { words: `${words}, ${model.provider.name}.`, provider: model.provider.id }
}

export function ShareWindow(props: {
  readonly shared: Shareable
  readonly open: boolean
  /** Someone already chosen, when the window opens from their page. */
  readonly person?: PersonView
  readonly onClose: () => void
}) {
  const alone = useAlone()
  return (
    <Dialog title={`Share ${props.shared.name}`} open={props.open} onClose={props.onClose}>
      {!props.open ? null : alone ? (
        <P>
          This Wica runs for you alone, on this computer, so nobody else can come in. To share a
          Wicamarade, use a Wica that several people reach.
        </P>
      ) : (
        <Sharing {...props} />
      )}
    </Dialog>
  )
}

function Sharing(props: Parameters<typeof ShareWindow>[0]) {
  const { shared } = props
  const access = useResource((client) => client.access(shared.kind, shared.id), shared.id)
  const [way, setWay] = useState<'person' | 'link'>('person')
  const changed = useAround().reload
  if (access.state === 'loading') return <Skeleton lines={6} label="Reading who has it" />
  if (access.state === 'failed')
    return <Unread onRetry={access.reload}>{describe(access.failure)}</Unread>
  const reload = async () => {
    await Promise.all([access.reload(), changed()])
  }
  const pass = { ...props, access: access.value, reload }
  return (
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
      {way === 'person' ? <WithPerson {...pass} /> : <ByLink {...pass} />}
      <AlreadyIn {...pass} />
      <Help>
        {shared.kind === 'agent'
          ? 'All of it is shared, with what it already knows. To share less, make another Wicamarade.'
          : 'All of it is shared, with everything said before.'}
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
    if (kept === undefined || ORDER.indexOf(kept.level) < ORDER.indexOf(it.level))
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
    who === null ? (username === '' ? 'This person' : `@${username}`) : firstNameOf(who)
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
          ? `${called} was asked. ${shared.name} opens for them once they accept.`
          : `${called} is now in ${shared.name}.`,
        ...(asked
          ? {}
          : {
              action: {
                label: 'Undo',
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
            label="People you know"
            onChoose={(person) => {
              const off = who?.id === person.id
              setFailure(null)
              setChosen(off ? null : person)
              setTyped(off || person.username === null ? '' : `@${person.username}`)
            }}
          />
        )}
        <TextInput
          label={known.size === 0 ? 'Their username' : 'Or their username'}
          placeholder="@sam"
          value={typed}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            setTyped(event.target.value)
            setChosen(null)
            setFailure(null)
          }}
          error={already ? `${called} is already in ${shared.name}.` : (failure ?? undefined)}
          {...submitOnEnter(() => void share())}
        />
        {nobody || direct ? null : (
          <Help>
            {`${called} is not one of your contacts: a request goes first, and nothing is shared until they accept.`}
          </Help>
        )}
      </WebView>
      <Part title="What you allow">
        <Levels kind={shared.kind} levels={ORDER} value={level} onChange={setLevel} />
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
              nobody ? 'Share' : direct ? (`Share with ${called}` as 'Share') : 'Send the request'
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
  const { shared, access } = props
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
            <Button variant="quiet" onClick={() => setMaking(true)} label="Make another link" />
          </Row>
        </>
      ) : (
        <>
          <P>Whoever opens it needs no account, and is there at once.</P>
          <Part title="What you allow">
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
              <Help>This Wica limits how many messages each of them sends in a day.</Help>
            </>
          )}
          <Failure>{failure}</Failure>
          <WebView style={classes('wica-share-act')}>
            <Says>{sharingWords('Anyone with the link', shared.name, level, access.reach)}</Says>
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
                label="Make the link"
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
  const { link, shared } = props
  const [copied, setCopied] = useState(false)
  const address = addressOf(link)
  const paid = useBankWords(link.bank)
  const came =
    link.people === 0
      ? 'Nobody came by it yet.'
      : `${link.people} ${link.people === 1 ? 'person' : 'people'} came by it.`
  return (
    <Part title={link.level === 'see' ? 'A link to read it is open' : 'The link is open'}>
      <WebText style={classes('wica-address')} selectable>
        {address}
      </WebText>
      <Help>
        {`${sharingWords('Anyone with the link', shared.name, link.level, props.access.reach)}${paid} ${came} Closing it ends their access at once, except for those you shared it with otherwise.`}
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
          label={copied ? 'Copied' : 'Copy the link'}
        />
        <Button variant="ink" busy={props.busy} onClick={props.onClose} label="Close the link" />
      </Row>
    </Part>
  )
}

/** Which bank pays for what someone asks, as a sentence after the others; nothing for a key. */
function useBankWords(bank: string | null | undefined): string {
  const name = useBankNames()(bank)
  return bank === undefined
    ? ''
    : name === null
      ? ' The bank that paid for them is gone, so they get no answer.'
      : ` The bank ${name} pays for what they ask.`
}
/** The name of a bank of the person, `null` for one that is gone. */
function useBankNames() {
  const banks = useBanks()
  return (id: string | null | undefined): string | null =>
    (banks.state === 'ready' && banks.value.banks.find((it) => it.id === id)?.name) || null
}

/** Who has it, by name and by a link: how much they may do, and the way to take it back. */
export function AlreadyIn(props: Pick<Shown, 'shared' | 'access' | 'reload'>) {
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
              if (ORDER.indexOf(level) < ORDER.indexOf(it.level)) {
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
          text: `${nameOf(it)} can no longer open ${shared.name}.`,
          action: { label: 'Undo', run: () => set(it, it.level) },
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
        ? 'Everyone here'
        : 'The organization'
  }
  const remove = (it: AccessView) =>
    busy.run(JSON.stringify(it.with), async () => {
      const done = await client.takeAccess(shared.kind, shared.id, { with: it.with })
      notice(
        done.ok
          ? { text: `${nameOf(it)} can no longer open ${shared.name}.` }
          : { text: describe(done.failure), warn: true },
      )
      await props.reload()
    })
  const byName =
    named.length === 0 ? null : (
      <Part title="Already in it">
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
                    {...(it.bank === undefined
                      ? {}
                      : { says: `paid by ${bankName(it.bank) ?? 'a bank that is gone'}` })}
                  />
                )}
                <Select
                  label={`What ${nameOf(it)} can do`}
                  className="wica-bare-field"
                  value={it.level}
                  disabled={busy.on(JSON.stringify(it.with))}
                  onChange={(event) => void set(it, event.target.value as ShareLevel)}
                  options={LEVEL_OPTIONS}
                />
                <Button variant="quiet" onClick={() => void set(it, null)} label="Remove" />
              </WebView>
            )
          })}
        </WebView>
      </Part>
    )
  const noReturn =
    access.links.length === 0 || named.length + came.length === 0 ? null : (
      <Help>
        Someone you remove cannot come back by a link that is open now, but could with another
        browser. Closing the link is the only sure way to keep them out.
      </Help>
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
      <Part title="Came by a link">
        <WebView role="list" style={classes('wica-members')}>
          {came.map((it) => {
            const person = personIn(it)
            return person === null ? null : (
              <WebView key={person.id} role="listitem" style={classes('wica-member')}>
                <Face person={person} size={34} />
                <WebView style={classes('wica-member-name')}>
                  <WebText style={classes('wica-strong')}>{person.name}</WebText>
                  <WebText style={classes('wica-handle')}>
                    {`${person.username === null ? '' : `@${person.username}, `}came ${dayWords(new Date(it.since))}`}
                  </WebText>
                </WebView>
                <Button
                  variant="quiet"
                  busy={busy.on(JSON.stringify(it.with))}
                  onClick={() => void remove(it)}
                  label="Remove"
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
