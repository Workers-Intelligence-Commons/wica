// Connectors (ADR 0024): services whose tools agents use, from Wica's catalog or a server's
// address, each with one account or more. The same section serves the person, an organization
// and this Wica; the person also sees what their organizations and this Wica share with them
// (ADR 0028). Wica reaches each one directly or through one of the person's machines (ADR 0047),
// and its card says which.

import type {
  AccountView,
  CatalogEntryView,
  CatalogSuiteView,
  ConnectorAccountView,
  ConnectorView,
  MachineView,
  VisibilityView,
} from '@workers-intelligence-commons/wica-client'
import {
  type Resource,
  useConnectorCatalog,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Badge,
  Button,
  Dialog,
  SecretField,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { say, useWords } from '../language/i18n.ts'
import { Menu, type MenuItem } from '../ui/Menu.tsx'
import { OutLink } from '../Link.tsx'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  Help,
  Ledger,
  P,
  Row,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { color, space, text } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { shareWithCircle } from './circle.ts'
import {
  Confirm,
  Description,
  Fold,
  Loaded,
  ownedBy,
  ownerOf,
  Panel,
  type Scope,
  useChanges,
  useConfirm,
} from './frame.tsx'
import { manages } from './tree.ts'
import { useFocusBack, useFocusFirstField } from '../ui/focus.ts'
import { slugOf } from '../ui/slug.ts'

/** A Connector's name or an account's label, as Wica takes them. */
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/u
const wrongName = () => say('settings:wrongName')
const taken = (name: string) => say('connectors:taken', { name })

/** What Wica said when the person came back from a sign-in, read from the page's address. */
export function signInOutcome(search: string): string | null {
  const query = new URLSearchParams(search)
  if (query.has('connected')) return say('connectors:signedIn')
  const error = query.get('error')
  if (error === null) return null
  if (error === 'UnknownSignIn') return say('connectors:signInExpired')
  if (error === 'SecretWithheld') return say('connectors:signInWithheld')
  return error === 'MachineUnreachable'
    ? say('connectors:machineUnreachable')
    : say('connectors:signInRefused')
}

/** Where a shared Connector or skill comes from, as "From <organization>" or "From this Wica". */
export function fromText(owner: ConnectorView['owner'], account: AccountView): string | null {
  if (owner.kind === 'person') return null
  if (owner.kind === 'instance') return say('connectors:fromWica')
  const name = account.organizations.find((o) => o.id === owner.id)?.name ?? owner.id
  return say('connectors:fromNamed', { name })
}

/** Whom the person shares their own Connector with, or `null` while it stays theirs alone. */
export function sharedText(connector: ConnectorView, account: AccountView): string | null {
  if (connector.owner.kind !== 'person') return null
  const { visibility } = connector
  if (visibility.level === 'instance') return say('connectors:sharedWithAll')
  if (visibility.level === 'private') return null
  const name =
    account.organizations.find((o) => o.id === visibility.organizationId)?.name ??
    visibility.organizationId
  return say('connectors:sharedWith', { name })
}

/**
 * The way Wica reaches a Connector's server, as its card says it: directly, or through a machine,
 * named when the person sees it, and said offline when it is.
 */
export function pathText(connector: ConnectorView, machines: readonly MachineView[]): string {
  if (connector.machine === null) return say('connectors:direct')
  const machine = machines.find((m) => m.id === connector.machine)
  if (machine === undefined) return say('connectors:throughUnknown')
  return machine.online
    ? say('connectors:through', { name: machine.name })
    : say('connectors:throughOffline', { name: machine.name })
}

/** The value of the choice "Wica reaches it" that means no machine. */
const DIRECT = ''

/** The choice between reaching a server directly and through one of the person's machines. */
function PathChoice(props: {
  readonly machines: readonly MachineView[]
  readonly value: string
  readonly onChange: (value: string) => void
}) {
  const t = useWords()
  return (
    <Choice
      label={t('connectors:reaches')}
      hint={t('connectors:reachesHint')}
      options={[
        { value: DIRECT, label: t('connectors:directly') },
        ...props.machines.map((m) => ({
          value: m.id,
          label: t('connectors:throughMachine', { name: m.name }),
        })),
      ]}
      value={props.value}
      onChange={props.onChange}
    />
  )
}

/** Why Wica did not take an address, for the way the person chose. */
const addressRefused = (throughMachine: boolean) =>
  throughMachine ? say('connectors:addressRefusedThrough') : say('connectors:addressRefused')

/** A choice of the window "Who can use it", one value for each visibility it offers. */
const ONLY_YOU = 'private'
const EVERYONE = 'instance'
const visibilityValue = (visibility: VisibilityView) =>
  visibility.level === 'organization'
    ? `organization:${visibility.organizationId}`
    : visibility.level
const visibilityOf = (value: string): VisibilityView =>
  value === EVERYONE
    ? { level: 'instance' }
    : value.startsWith('organization:')
      ? { level: 'organization', organizationId: value.slice('organization:'.length) }
      : { level: 'private' }

export function Connectors(props: {
  readonly scope: Scope
  readonly account: AccountView
  /** On a Wica for one person, there is nobody to share a Connector with. */
  readonly singlePerson?: boolean
}) {
  const t = useWords()
  const { scope, account } = props
  const client = useWicaClient()
  const connectors = useResource((c) => c.connectors())
  const machines = useResource((c) => c.machines())
  const machineList = machines.state === 'ready' ? machines.value.machines : []
  const catalog = useConnectorCatalog()
  const organization = scope.kind === 'organization' ? scope.name : undefined
  const canManage = scope.kind !== 'organization' || manages(scope.role)
  const outcome = signInOutcome(typeof location === 'undefined' ? '' : location.search)

  const reload = async () => {
    await Promise.all([connectors.reload(), catalog.reload(), machines.reload()])
  }
  const changes = useChanges(reload, organization)
  const [window, setWindow] = useState<ConnectorWindowState | null>(null)
  const removeConnector = useConfirm(
    (connector: ConnectorView) => client.removeConnector(connector.id),
    reload,
    organization,
  )
  const removeAccount = useConfirm(
    (target: { connector: ConnectorView; account: ConnectorAccountView }) =>
      client.removeConnectorAccount(target.connector.id, target.account.id),
    reload,
    organization,
    (failure, target) =>
      failure._tag === 'LastAccount'
        ? t('connectors:lastAccount', { service: serviceName(target.connector) })
        : null,
  )

  const entries = catalog.state === 'ready' ? catalog.value.entries : []
  const { entryOf, serviceName, signIn, connect, connectSuite } = useServiceSignIn({
    scope,
    connectors,
    entries,
    changes,
    onWindow: setWindow,
  })

  const description =
    scope.kind === 'person'
      ? t('connectors:yours')
      : scope.kind === 'instance'
        ? t('connectors:everyones')
        : canManage
          ? t('connectors:managed', { name: scope.name })
          : t('connectors:members', { name: scope.name })

  return (
    <Stack>
      <Description>{description}</Description>
      {outcome ? (
        <WebView role="status">
          <P>{outcome}</P>
        </WebView>
      ) : null}
      <Loaded
        resource={connectors}
        label={loading(scope)}
        {...(organization ? { organization } : {})}
      >
        {({ connectors: all }) => {
          const own = all.filter((c) => ownedBy(c.owner, scope))
          const shared = scope.kind === 'person' ? all.filter((c) => !ownedBy(c.owner, scope)) : []
          // A Connector shared with the person is managed in its owner's own section.
          const card = (connector: ConnectorView, mine: boolean) => (
            <ConnectorCard
              key={connector.id}
              connector={connector}
              entry={entryOf(connector)}
              path={pathText(connector, machineList)}
              from={mine ? sharedText(connector, account) : fromText(connector.owner, account)}
              manage={mine && connector.manage && canManage}
              busy={changes.busy}
              signingIn={changes.on}
              menu={
                mine && connector.manage && canManage
                  ? [
                      ...(scope.kind === 'person' &&
                      connector.owner.kind === 'person' &&
                      props.singlePerson !== true
                        ? [
                            {
                              label: t('settings:whoCanUse'),
                              onPress: () => setWindow({ kind: 'share', connector }),
                            },
                          ]
                        : []),
                      ...(connector.catalogId === null ||
                      machineList.length > 0 ||
                      connector.machine !== null
                        ? [
                            {
                              label: t('connectors:changePath'),
                              onPress: () => setWindow({ kind: 'address', connector }),
                            },
                          ]
                        : []),
                      ...(connector.erase === true
                        ? [
                            {
                              label: t('connectors:removeNamed', {
                                name: entryOf(connector)?.name ?? connector.name,
                              }),
                              onPress: () => removeConnector.ask(connector),
                            },
                          ]
                        : []),
                    ]
                  : []
              }
              onSignIn={(a) => void signIn(connector, a)}
              onKey={(a) => setWindow({ kind: 'key', connector, account: a })}
              onRename={(a) => setWindow({ kind: 'rename', connector, account: a })}
              onRemove={(a) => removeAccount.ask({ connector, account: a })}
              onAddAccount={() => setWindow({ kind: 'account', connector })}
            />
          )
          return (
            <>
              {scope.kind === 'person' ? (
                <Heading level={3}>{t('connectors:yourConnectors')}</Heading>
              ) : null}
              {own.length === 0 ? (
                <Empty>
                  {canManage
                    ? t('connectors:none')
                    : t('connectors:noneShared', { organization: organization ?? '' })}
                </Empty>
              ) : null}
              {own.map((connector) => card(connector, true))}
              {shared.length > 0 ? (
                <>
                  <Heading level={3}>{t('connectors:sharedWithYou')}</Heading>
                  {shared.map((connector) => card(connector, false))}
                </>
              ) : null}
            </>
          )
        }}
      </Loaded>
      <Failure>{changes.failure}</Failure>
      {canManage ? (
        <>
          <Heading level={3}>{t('connectors:addService')}</Heading>
          <Loaded resource={catalog} label={t('connectors:servicesLoading')}>
            {({ entries: list, suites }) => (
              <WebView role="list" style={classes('wica-services')}>
                {suites.map((suite) => (
                  <WebView key={suite.id} role="listitem" style={classes('wica-service')}>
                    <ServiceLogo name={suite.name} logo={suite.logo} />
                    <WebView style={classes('wica-service-words')}>
                      <WebText style={text.cue}>{suite.name}</WebText>
                      <Help>{suite.description}</Help>
                    </WebView>
                    <Button
                      busy={changes.on(suite.id)}
                      disabled={changes.busy}
                      onClick={() => void connectSuite(suite)}
                      label={t('connectors:connectAll')}
                    />
                  </WebView>
                ))}
                {list.map((entry) => (
                  <WebView key={entry.id} role="listitem" style={classes('wica-service')}>
                    <ServiceLogo name={entry.name} logo={entry.logo} />
                    <WebView style={classes('wica-service-words')}>
                      <WebText style={text.cue}>{entry.name}</WebText>
                      <Help>{entry.description}</Help>
                    </WebView>
                    <Button
                      busy={changes.on(entry.id)}
                      disabled={changes.busy}
                      onClick={() => void connect(entry)}
                      label={t('connectors:connect')}
                    />
                  </WebView>
                ))}
              </WebView>
            )}
          </Loaded>
        </>
      ) : null}
      {canManage ? (
        <Fold title={t('settings:advanced')}>
          <ByAddress
            scope={scope}
            machines={machineList}
            reload={reload}
            organization={organization}
          />
        </Fold>
      ) : null}
      <Confirm
        {...removeConnector.props}
        title={t('connectors:removeTitle')}
        question={t('connectors:removeAsk', {
          name: removeConnector.asked ? serviceName(removeConnector.asked) : '',
        })}
      />
      <Confirm
        {...removeAccount.props}
        title={t('connectors:removeAccountTitle')}
        question={t('connectors:removeAccountAsk', {
          name: removeAccount.asked?.account.label ?? '',
        })}
      />
      {window ? (
        <ConnectorWindow
          window={window}
          entry={entryOf(window.connector)}
          service={serviceName(window.connector)}
          account={account}
          machines={machineList}
          organization={organization}
          onClose={() => setWindow(null)}
          onDone={async (next) => {
            setWindow(next)
            await reload()
          }}
          onSignIn={(connector, a) => void signIn(connector, a)}
        />
      ) : null}
    </Stack>
  )
}

/**
 * Connecting a service of the catalog and signing its accounts in, for a section of Settings or
 * for setup. A service that takes a key opens the window for it through `onWindow`; the others
 * leave for the service's own page, which sends the person back to Wica.
 */
export function useServiceSignIn(given: {
  readonly scope: Scope
  readonly connectors: Resource<{ connectors: ConnectorView[] }>
  readonly entries: readonly CatalogEntryView[]
  readonly changes: ReturnType<typeof useChanges>
  readonly onWindow: (window: ConnectorWindowState) => void
}) {
  const client = useWicaClient()
  const { scope, connectors, entries, changes, onWindow } = given
  const entryOf = (connector: ConnectorView) =>
    entries.find((entry) => entry.id === connector.catalogId)
  const serviceName = (connector: ConnectorView) => entryOf(connector)?.name ?? connector.name

  /**
   * Signs an account in: a key to paste, or the service's own page. Answers whether the sign-in
   * started.
   */
  const signIn = async (
    connector: ConnectorView,
    connectorAccount: ConnectorAccountView,
    suite?: true,
  ): Promise<boolean> => {
    const entry = entryOf(connector)
    if (entry?.signIn[0] === 'key') {
      onWindow({ kind: 'key', connector, account: connectorAccount })
      return true
    }
    const started = await changes.run(
      () => client.signInConnector(connector.id, connectorAccount.id, suite),
      (failure) =>
        failure._tag === 'SignInFailed'
          ? say('connectors:refusedBy', { service: serviceName(connector) })
          : null,
      connectorAccount.id,
    )
    if (started === null) return false
    location.assign(started.url)
    return true
  }

  /**
   * Connects a service of the catalog, then signs its first account in. A service connected
   * already signs in its account that waits for it, or takes another account.
   */
  const connect = async (entry: CatalogEntryView) => {
    const present =
      connectors.state === 'ready'
        ? connectors.value.connectors.find(
            (c) => c.catalogId === entry.id && ownedBy(c.owner, scope),
          )
        : undefined
    if (present) {
      const waiting = present.accounts.find((a) => a.status === 'sign-in')
      if (waiting) await signIn(present, waiting)
      else onWindow({ kind: 'account', connector: present })
      return
    }
    const added = await changes.run(
      () =>
        client.addConnector({
          catalogId: entry.id,
          ...(scope.kind === 'person' ? {} : { owner: ownerOf(scope) }),
        }),
      (failure) => (failure._tag === 'NameTaken' ? taken(entry.id) : null),
      entry.id,
    )
    const first = added?.accounts[0]
    if (added && first && first.status === 'sign-in' && !(await signIn(added, first))) {
      // A service whose first sign-in could not start is taken back, so that no half-made tool
      // is offered as one that works.
      await client.removeConnector(added.id)
      await connectors.reload()
    }
  }

  /**
   * Connects every service of a suite at once, then signs the first one in, which signs in the
   * others that wait with it (ADR 0062). A suite whose sign-in could not start is taken back
   * only where this call made it, so a service the person had stays.
   */
  const connectSuite = async (suite: CatalogSuiteView) => {
    const before = new Set(
      connectors.state === 'ready' ? connectors.value.connectors.map((c) => c.id) : [],
    )
    const added = await changes.run(
      () =>
        client.addConnector({
          catalogId: suite.id,
          ...(scope.kind === 'person' ? {} : { owner: ownerOf(scope) }),
        }),
      (failure) => (failure._tag === 'NameTaken' ? taken(suite.name) : null),
      suite.id,
    )
    const first = added?.accounts.find((a) => a.status === 'sign-in')
    if (!added || !first) {
      await connectors.reload()
      return
    }
    if (!(await signIn(added, first, true))) {
      const made = await client.connectors()
      if (made.ok)
        for (const c of made.value.connectors)
          if (!before.has(c.id) && c.catalogId !== null && suite.services.includes(c.catalogId))
            await client.removeConnector(c.id)
      await connectors.reload()
    }
  }

  return { entryOf, serviceName, signIn, connect, connectSuite }
}

const loading = (scope: Scope) =>
  scope.kind === 'person'
    ? say('connectors:loading')
    : scope.kind === 'organization'
      ? say('connectors:loadingOf', { name: scope.name })
      : say('connectors:loadingHere')

/** A Simple Icons path, 24 units wide, as an image drawn in white. */
const logoImage = (path: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    // no translation: this is an image.
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#ffffff" d="${path}"/></svg>`,
  )}`

/**
 * A service's mark: the logo Wica's catalog gives, on its colour, or the initial of a server
 * added by its address.
 */
export function ServiceLogo(props: {
  readonly name: string
  readonly logo?: { readonly path: string; readonly color: string } | undefined
}) {
  const { logo } = props
  return (
    <View
      aria-hidden
      style={[styles.logo, logo ? { backgroundColor: logo.color, borderColor: logo.color } : null]}
    >
      {logo ? (
        <Image source={{ uri: logoImage(logo.path) }} style={styles.mark} />
      ) : (
        <WebText style={styles.initial}>{props.name.slice(0, 1).toUpperCase()}</WebText>
      )}
    </View>
  )
}

/**
 * What an account's badge says: whether it waits for a sign-in, or is signed in. An account of a
 * server added by its address that needs no sign-in says nothing, since Wica has not reached it.
 */
export function accountStatus(
  status: ConnectorAccountView['status'],
  signsIn: boolean,
): { readonly word: string; readonly ready: boolean } | null {
  if (status !== 'ready') return { word: say('connectors:needsSignIn'), ready: false }
  return signsIn ? { word: say('connectors:isSignedIn'), ready: true } : null
}

/**
 * A Connector: its service, then its accounts. The one action an account needs, a sign-in, is a
 * button; the rest waits behind the three dots, of the card for one account, of each account for
 * several, whose names then tell them apart.
 */
function ConnectorCard(props: {
  readonly connector: ConnectorView
  readonly entry: CatalogEntryView | undefined
  /** The way Wica reaches its server, as `pathText` says it. */
  readonly path: string
  readonly from: string | null
  readonly manage: boolean
  readonly busy: boolean
  /** Whether the sign-in of this account is under way. */
  readonly signingIn: (accountId: string) => boolean
  readonly menu: readonly MenuItem[]
  readonly onSignIn: (account: ConnectorAccountView) => void
  readonly onKey: (account: ConnectorAccountView) => void
  readonly onRename: (account: ConnectorAccountView) => void
  readonly onRemove: (account: ConnectorAccountView) => void
  readonly onAddAccount: () => void
}) {
  const t = useWords()
  const { connector, entry } = props
  const name = entry?.name ?? connector.name
  const single = connector.accounts.length === 1
  const accountItems = (account: ConnectorAccountView): MenuItem[] =>
    props.manage
      ? [
          ...(entry === undefined
            ? [{ label: t('connectors:useKey'), onPress: () => props.onKey(account) }]
            : []),
          {
            label: single ? t('connectors:renameAccount') : t('settings:rename'),
            onPress: () => props.onRename(account),
          },
          // The last account goes with its service, which the card's menu removes.
          ...(single
            ? []
            : [
                {
                  label: t('connectors:removeThisAccount'),
                  onPress: () => props.onRemove(account),
                },
              ]),
        ]
      : []
  const only = single ? connector.accounts[0] : undefined
  const cardItems: MenuItem[] = [
    ...(only ? accountItems(only) : []),
    ...(props.manage ? [{ label: t('connectors:addAnother'), onPress: props.onAddAccount }] : []),
    ...props.menu,
  ]
  const signsIn = entry !== undefined && entry.signIn.length > 0
  const accountLine = (account: ConnectorAccountView, menu: boolean) => {
    const status = accountStatus(account.status, signsIn)
    return (
      <View key={account.id} style={styles.account}>
        {single ? null : <WebText style={text.body}>{account.label}</WebText>}
        {status === null ? null : (
          <Badge status={status.ready ? 'admitted' : 'pending'}>{status.word}</Badge>
        )}
        <Spacer />
        {props.manage && account.status === 'sign-in' ? (
          <Button
            variant="primary"
            busy={props.signingIn(account.id)}
            disabled={props.busy}
            onClick={() => props.onSignIn(account)}
            label={t('connectors:signIn')}
          />
        ) : null}
        {menu ? (
          <Menu
            label={t('connectors:more', { name: account.label })}
            items={accountItems(account)}
          />
        ) : null}
      </View>
    )
  }
  return (
    <WebView role="group" aria-label={name} style={styles.card}>
      <Row gap={space[2]}>
        <ServiceLogo name={name} logo={entry?.logo} />
        <View style={styles.title}>
          <WebText style={text.cue}>{name}</WebText>
          {props.from ? <Aside>{props.from}</Aside> : null}
        </View>
        {only ? accountLine(only, false) : null}
        <Menu label={t('connectors:more', { name })} items={cardItems} />
      </Row>
      {entry === undefined ? <Ledger style={styles.address}>{connector.url}</Ledger> : null}
      <Help>{props.path}</Help>
      {single ? null : connector.accounts.map((account) => accountLine(account, props.manage))}
    </WebView>
  )
}

/** A window of a Connector: a new account, a key, a new label, its address, who uses it. */
export type ConnectorWindowState =
  | { readonly kind: 'account'; readonly connector: ConnectorView }
  | {
      readonly kind: 'key' | 'rename'
      readonly connector: ConnectorView
      readonly account: ConnectorAccountView
    }
  | { readonly kind: 'address' | 'share'; readonly connector: ConnectorView }

export function ConnectorWindow(props: {
  readonly window: ConnectorWindowState
  readonly entry: CatalogEntryView | undefined
  readonly service: string
  readonly account: AccountView
  /** The machines the person may use, which a Connector can be reached through. */
  readonly machines?: readonly MachineView[]
  readonly organization: string | undefined
  readonly onClose: () => void
  readonly onDone: (next: ConnectorWindowState | null) => Promise<void>
  readonly onSignIn: (connector: ConnectorView, account: ConnectorAccountView) => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const { window, service } = props
  const { connector } = window
  // The person types at once what the window asks.
  const box = useFocusFirstField()
  const changes = useChanges(undefined, props.organization)
  const [value, setValue] = useState(
    window.kind === 'rename'
      ? window.account.label
      : window.kind === 'address'
        ? connector.url
        : '',
  )
  const [visibility, setVisibility] = useState(visibilityValue(connector.visibility))
  const machines = props.machines ?? []
  const [machine, setMachine] = useState(connector.machine ?? DIRECT)
  const byAddress = connector.catalogId === null
  /** Whether the field is an account's label, which Wica takes as a short name. */
  const named = window.kind === 'account' || window.kind === 'rename'
  const [wrong, setWrong] = useState<string | null>(null)
  const nameFailure = (failure: { _tag: string }) =>
    failure._tag === 'NameTaken'
      ? taken(value.trim())
      : failure._tag === 'InvalidRequest'
        ? wrongName()
        : null

  const save = async () => {
    if (changes.busy) return
    const trimmed = named ? slugOf(value, 32) : value.trim()
    if (named) setValue(trimmed)
    switch (window.kind) {
      case 'account': {
        if (!NAME.test(trimmed)) return setWrong(wrongName())
        const added = await changes.run(
          () => client.addConnectorAccount(connector.id, { label: trimmed }),
          nameFailure,
        )
        if (added === null) return
        await props.onDone(null)
        const created = added.accounts.find((a) => a.label === trimmed)
        if (created && created.status === 'sign-in') props.onSignIn(added, created)
        return
      }
      case 'rename': {
        if (!NAME.test(trimmed)) return setWrong(wrongName())
        const renamed = await changes.run(
          () => client.updateConnectorAccount(connector.id, window.account.id, { label: trimmed }),
          nameFailure,
        )
        if (renamed !== null) await props.onDone(null)
        return
      }
      case 'key': {
        if (!trimmed) return changes.setFailure(t('connectors:pasteFirst'))
        const saved = await changes.run(() =>
          client.setConnectorKey(connector.id, window.account.id, { value: trimmed }),
        )
        if (saved !== null) await props.onDone(null)
        return
      }
      case 'address': {
        const moved = await changes.run(
          () =>
            client.updateConnector(connector.id, {
              ...(byAddress ? { url: trimmed } : {}),
              machine: machine === DIRECT ? null : machine,
            }),
          (failure) =>
            failure._tag === 'InvalidRequest' ? addressRefused(machine !== DIRECT) : null,
        )
        if (moved !== null) await props.onDone(null)
        return
      }
      case 'share': {
        const shared = await changes.run(() =>
          shareWithCircle(client, 'connector', connector.id, visibilityOf(visibility)),
        )
        if (shared !== null) await props.onDone(null)
      }
    }
  }

  const title =
    window.kind === 'account'
      ? t('connectors:addAccountTo', { service })
      : window.kind === 'key'
        ? t('connectors:pasteKeyFor', { service })
        : window.kind === 'rename'
          ? t('settings:renameNamed', { name: window.account.label })
          : window.kind === 'address'
            ? t('connectors:howReaches', { service })
            : t('settings:whoCanUse')
  const field = named ? (
    <TextInput
      label={t('connectors:label')}
      hint={t('connectors:labelHint')}
      error={wrong}
      value={value}
      maxLength={32}
      onChange={(e) => {
        setValue(e.target.value)
        setWrong(null)
      }}
      onBlur={() => setValue(slugOf(value, 32))}
      {...submitOnEnter(() => void save())}
    />
  ) : window.kind === 'key' ? (
    <>
      <SecretField
        label={t('connectors:key')}
        hint={t('connectors:keyHint', { service })}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        {...submitOnEnter(() => void save())}
      />
      {props.entry ? (
        <OutLink href={props.entry.documentation} newTab alone>
          {t('connectors:howToKey')}
        </OutLink>
      ) : null}
    </>
  ) : window.kind === 'address' ? (
    <>
      {byAddress ? (
        <TextInput
          label={t('connectors:address')}
          type="url"
          hint={t('connectors:newAddressHint')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          {...submitOnEnter(() => void save())}
        />
      ) : null}
      {machines.length > 0 || connector.machine !== null ? (
        <PathChoice
          machines={
            connector.machine === null || machines.some((m) => m.id === connector.machine)
              ? machines
              : [
                  ...machines,
                  { id: connector.machine, name: t('connectors:itsMachine') } as MachineView,
                ]
          }
          value={machine}
          onChange={setMachine}
        />
      ) : null}
    </>
  ) : (
    <Choice
      label={t('settings:whoCanUse')}
      labelHidden
      options={[
        { value: ONLY_YOU, label: t('settings:onlyYou') },
        ...props.account.organizations
          .filter((o) => manages(o.role))
          .map((o) => ({
            value: `organization:${o.id}`,
            label: t('settings:membersOf', { name: o.name }),
          })),
        // Only an administrator shares with everyone on this Wica (ADR 0024).
        ...(props.account.administrator
          ? [{ value: EVERYONE, label: t('connectors:everyoneHere') }]
          : []),
      ]}
      value={visibility}
      onChange={setVisibility}
    />
  )
  const button = window.kind === 'account' ? t('connectors:addAndSignIn') : t('settings:save')
  return (
    <Dialog open onClose={props.onClose} title={title} closeLabel={t('common:cancel')}>
      <View ref={box as never} style={styles.window}>
        {field}
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={changes.busy}
            onClick={() => void save()}
            label={button}
          />
        </Row>
      </View>
    </Dialog>
  )
}

/** A server added by its address, folded until the person opens it. */
function ByAddress(props: {
  readonly scope: Scope
  readonly machines: readonly MachineView[]
  readonly reload: () => Promise<void>
  readonly organization: string | undefined
}) {
  const t = useWords()
  const client = useWicaClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [machine, setMachine] = useState(DIRECT)
  const [wrong, setWrong] = useState<string | null>(null)
  const changes = useChanges(props.reload, props.organization)
  const box = useFocusFirstField(open)
  const opener = useFocusBack(open)
  const add = async () => {
    if (changes.busy) return
    const named = slugOf(name, 32)
    setName(named)
    if (!NAME.test(named)) return setWrong(wrongName())
    const added = await changes.run(
      () =>
        client.addConnector({
          name: named,
          url: url.trim(),
          ...(machine === DIRECT ? {} : { machine }),
          ...(props.scope.kind === 'person' ? {} : { owner: ownerOf(props.scope) }),
        }),
      (failure) =>
        failure._tag === 'NameTaken'
          ? taken(named)
          : failure._tag === 'InvalidRequest'
            ? addressRefused(machine !== DIRECT)
            : null,
    )
    if (added === null) return
    setName('')
    setUrl('')
    setMachine(DIRECT)
  }
  if (!open)
    return (
      <Row>
        <Button
          ref={opener}
          variant="quiet"
          onClick={() => setOpen(true)}
          label={t('connectors:addByAddress')}
        />
      </Row>
    )
  return (
    <Panel label={t('connectors:addServer')} box={box}>
      <Heading level={3}>{t('connectors:addServer')}</Heading>
      <TextInput
        label={t('settings:name')}
        hint={t('connectors:serverNameHint')}
        error={wrong}
        value={name}
        maxLength={32}
        onChange={(e) => {
          setName(e.target.value)
          setWrong(null)
        }}
        onBlur={() => setName(slugOf(name, 32))}
      />
      <TextInput
        label={t('connectors:address')}
        type="url"
        hint={machine === DIRECT ? t('connectors:addressHint') : t('connectors:addressHintThrough')}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        {...submitOnEnter(() => void add())}
      />
      {props.machines.length === 0 ? null : (
        <PathChoice machines={props.machines} value={machine} onChange={setMachine} />
      )}
      <Failure>{changes.failure}</Failure>
      <Row gap={space[2]}>
        <Button
          variant="primary"
          busy={changes.busy}
          onClick={() => void add()}
          label={t('settings:add')}
        />
        <Button variant="quiet" onClick={() => setOpen(false)} label={t('common:cancel')} />
      </Row>
    </Panel>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: space[2],
    padding: space[4],
    borderWidth: 1,
    borderColor: color.line,
  },
  account: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[2],
    paddingVertical: space[2],
    borderTopWidth: 1,
    borderColor: color.line,
  },
  logo: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.lineStrong,
    borderRadius: 3,
  },
  initial: { ...text.cue, fontSize: 14 },
  // The name takes the room the menu leaves and wraps in it, so the menu stays at the end of its line.
  title: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0, gap: 2 },
  address: {
    fontSize: 13,
    lineHeight: 18,
    color: color.inkMuted,
    overflowWrap: 'anywhere',
  } as never,
  mark: { width: 18, height: 18 },
  window: { gap: space[4], minWidth: 280, maxWidth: 560 },
})
