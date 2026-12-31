// The settings, a room with its wall like every room (the wica-interface skill), grouped by who
// they act for (ADR 0026): the person's own sections, one group per organization they belong to,
// and this Wica for its administrators. Each section has its own address.

import { say, useWords } from '../language/i18n.ts'
import { useIsGuest } from '../people/people.ts'
import type {
  AccountView,
  ClientResult,
  InstanceSettingsView,
} from '@workers-intelligence-commons/wica-client'
import {
  type Resource,
  useAccount,
  useResource,
  useWayIn,
} from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Words } from '../language/Words.tsx'
import { Link } from '../Link.tsx'
import { navigate, type Route, type SettingsPlace } from '../navigation.ts'
import { Accounts } from '../settings/Accounts.tsx'
import { Programs } from '../settings/Programs.tsx'
import { Appearance } from '../settings/Appearance.tsx'
import { Connectors } from '../settings/Connectors.tsx'
import { Description, failureText, Loaded, type Scope } from '../settings/frame.tsx'
import { Known } from '../settings/Known.tsx'
import { Machines } from '../settings/Machines.tsx'
import { Members } from '../settings/Members.tsx'
import { Models } from '../settings/Models.tsx'
import { DefaultModel } from '../settings/DefaultModel.tsx'
import { Notifications } from '../settings/Notifications.tsx'
import { Organizations } from '../settings/Organizations.tsx'
import { Profile } from '../settings/Profile.tsx'
import { SignInWays } from '../settings/SignInWays.tsx'
import { Skills } from '../settings/Skills.tsx'
import {
  InstancePermissions,
  OrganizationPermissions,
  YourPermissions,
} from '../settings/Permissions.tsx'
import {
  type SettingsContext,
  type SettingsGroup,
  sees,
  settingsTree,
  titleOf,
} from '../settings/tree.ts'
import { RegisteredServices } from '../settings/instance/Clients.tsx'
import { Email } from '../settings/instance/Email.tsx'
import { Files, FileSize, PersonFiles } from '../settings/instance/Files.tsx'
import type { InstanceSection } from '../settings/instance/frame.tsx'
import { HistorySearch } from '../settings/instance/HistorySearch.tsx'
import { Limits } from '../settings/instance/Limits.tsx'
import { PeopleSignIn } from '../settings/instance/PeopleSignIn.tsx'
import { OfferedProviders, OwnModel, Subscriptions } from '../settings/instance/Providers.tsx'
import { UsageLimits } from '../settings/UsageLimits.tsx'
import { Wicamarades } from '../settings/Wicamarades.tsx'
import { YourData } from '../settings/YourData.tsx'
import { explains } from '../explain/explanations.ts'
import { Room } from '../rooms/Room.tsx'
import { Heading, HeadingRise, P, scrolls, Unread } from '../ui/kit.tsx'
import { Icon } from '@workers-intelligence-commons/icons'
import { color, space, text } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { WICA_VERSION } from '../version.ts'

/** The version of this Wica, quiet at the end of the list of sections, for a report or a question. */
export function WicaVersion() {
  const t = useWords()
  return (
    <WebText style={styles.version}>{t('settings:version', { version: WICA_VERSION })}</WebText>
  )
}

const samePlace = (a: SettingsPlace, b: SettingsPlace) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Below this width the list of sections and a section do not fit side by side: the page shows
 * the list alone at `/settings`, and a section alone, with a way back to the list, elsewhere.
 */
const SIDE_BY_SIDE = 640

export function Settings(props: {
  readonly place: SettingsPlace
  /** The Wicamarade the address names, whose settings open at once. */
  readonly agentId: string | null
  readonly skillId: string | null
  /** The address named no section. */
  readonly menu: boolean
  readonly onSignOut: (() => void) | null
}) {
  const t = useWords()
  const [box, setBox] = useState<{ readonly width: number; readonly height: number } | null>(null)
  const setWidth = setBox
  const width = box?.width ?? null
  const narrow = width !== null && width < SIDE_BY_SIDE
  const account = useAccount()
  // Whether Wica runs for one person without sign-in.
  const way = useWayIn()
  const guest = useIsGuest()
  const opened = props.place.group === 'organization' ? props.place.organizationId : null
  // An administrator may open an organization they do not belong to: its name comes from it.
  const organization = useResource(
    (client) =>
      opened === null
        ? Promise.resolve({ ok: true as const, value: null })
        : client.organization(opened),
    opened ?? '',
  )

  // What this Wica can be set to decides the sections of its administrators (ADR 0080).
  const administers = account.state === 'ready' && account.value.administrator
  const instance = useResource(
    (client): ClientResult<InstanceSettingsView | null> =>
      administers ? client.instanceSettings() : Promise.resolve({ ok: true, value: null }),
    String(administers),
  )

  // The line of the section shown is in sight in the list, even far down it.
  const nav = useRef<unknown>(null)
  const at = JSON.stringify(props.place)
  const ready = account.state === 'ready' && way.state === 'ready' && box !== null
  useEffect(() => {
    const list = nav.current as HTMLElement | null
    const line = list?.querySelector<HTMLElement>('.wica-nav-current')
    if (!ready || !list || !line || list.scrollHeight <= list.clientHeight) return
    const from = line.getBoundingClientRect()
    const to = list.getBoundingClientRect()
    if (from.top < to.top || from.bottom > to.bottom)
      list.scrollTop += from.top - to.top - (to.height - from.height) / 2
  }, [at, ready])

  // The first answer comes before anyone is known to administer: it says nothing of the sections.
  const unknown = administers && instance.state === 'ready' && instance.value === null
  if (
    account.state === 'loading' ||
    way.state === 'loading' ||
    instance.state === 'loading' ||
    unknown
  )
    return (
      <Frame onWidth={setWidth}>
        <Skeleton lines={6} label={t('settings:loading')} />
      </Frame>
    )
  if (account.state === 'failed')
    return (
      <Frame onWidth={setWidth}>
        <Unread onRetry={account.reload}>{failureText(account.failure)}</Unread>
      </Frame>
    )
  const context: SettingsContext = {
    account: account.value,
    singlePerson: way.state === 'ready' && way.value.mode === 'single-person',
    guest,
    several: !(instance.state === 'ready' && instance.value?.offers.several === false),
    opened:
      organization.state === 'ready' && organization.value !== null
        ? { id: organization.value.id, name: organization.value.name }
        : undefined,
  }
  const groups = settingsTree(context)
  const first = groups[0]!.sections[0]!.place
  const shown = sees(context, props.place)
  // A section alone on a narrow screen names itself on the wall, whose way back leads to the list.
  const alone = narrow && !props.menu && shown
  return (
    <Frame
      onWidth={setWidth}
      {...(alone
        ? {
            title: titleOf(context, props.place),
            about: ownerOf(groups, props.place),
            back: {
              to: { page: 'settings', place: first, menu: true },
              label: t('settings:backToAll'),
              word: t('settings:title'),
            },
          }
        : {})}
    >
      {narrow && !props.menu ? null : (
        <WebView
          role="navigation"
          aria-label={t('settings:title')}
          ref={nav}
          {...explains('settings-list')}
          style={[
            styles.nav,
            narrow ? styles.navAlone : classes('wica-nav-beside'),
            // Beside a section, the list scrolls by itself, so it stays in sight however long
            // the section is.
            narrow || box === null ? null : { maxHeight: box.height - 2 * space[6] },
          ]}
        >
          {groups.map((group, i) => (
            <NavGroup
              key={group.heading ?? 'you'}
              group={group}
              place={props.place}
              // One organization is always open: there is nothing to shorten.
              folds={folded(group) && groups.filter(folded).length > 1}
              follows={i > 0 && folded(groups[i - 1]!)}
            />
          ))}
          <WicaVersion />
        </WebView>
      )}
      {narrow && props.menu ? null : (
        <View style={styles.content}>
          {shown ? (
            <>
              {alone ? null : <Heading level={2}>{titleOf(context, props.place)}</Heading>}
              <HeadingRise.Provider value={alone ? 1 : 0}>
                <Section
                  place={props.place}
                  agentId={props.agentId}
                  skillId={props.skillId}
                  context={context}
                  instance={instance}
                  onSignOut={props.onSignOut}
                  onLeftAdministration={async () => {
                    // The person no longer administers this Wica: its group leaves the menu.
                    await account.reload()
                    navigate({ page: 'settings', place: PROFILE })
                  }}
                />
              </HeadingRise.Provider>
            </>
          ) : organization.state === 'loading' ? (
            <Skeleton lines={3} label={t('settings:organizationLoading')} />
          ) : (
            <>
              <Heading level={2}>{t('settings:noSection')}</Heading>
              <P>
                <Words
                  of="settings:notYours"
                  values={{ section: titleOf(context, first) }}
                  parts={{ a: <Link to={{ page: 'settings', place: first }} /> }}
                />
              </P>
            </>
          )}
        </View>
      )}
    </Frame>
  )
}

/** Whether a group is an organization's, which folds when the person has several. */
const folded = (group: SettingsGroup) =>
  group.sections.some(({ place }) => place.group === 'organization')

/**
 * The sections of one group, under its heading. An organization among several folds under its name,
 * so that the list stays short enough to read whole; the one of the section shown opens by itself.
 */
function NavGroup(props: {
  readonly group: SettingsGroup
  readonly place: SettingsPlace
  readonly folds: boolean
  /** It comes after another that folds: the two stand as lines of one list. */
  readonly follows: boolean
}) {
  const { group, folds } = props
  const holdsCurrent = group.sections.some((s) => samePlace(s.place, props.place))
  const [open, setOpen] = useState(holdsCurrent)
  useEffect(() => {
    if (holdsCurrent) setOpen(true)
  }, [holdsCurrent])
  const shown = !folds || open
  const words = (
    <>
      {group.heading}
      {group.role === null ? null : <WebText style={styles.role}> {group.role}</WebText>}
    </>
  )
  return (
    <View style={[styles.group, folds && props.follows ? styles.folding : null]}>
      {group.heading === null ? null : folds ? (
        <WebView role="heading" aria-level={2}>
          <Pressable
            role="button"
            aria-expanded={open}
            onPress={() => setOpen(!open)}
            style={classes('wica-nav-fold wic-focus')}
          >
            <Icon name={open ? 'caret-down' : 'caret-right'} size={16} />
            <WebText style={text.cue}>{words}</WebText>
          </Pressable>
        </WebView>
      ) : (
        <WebText role="heading" aria-level={2} style={styles.groupHeading}>
          {words}
        </WebText>
      )}
      {shown ? (
        <WebView role="list">
          {group.sections.map(({ place, title }) => {
            const current = samePlace(place, props.place)
            return (
              <WebView role="listitem" key={JSON.stringify(place)}>
                <Link
                  to={{ page: 'settings', place }}
                  current={current}
                  classNames={
                    current ? 'wica-nav-link wica-nav-current wic-focus' : 'wica-nav-link wic-focus'
                  }
                >
                  {title}
                </Link>
              </WebView>
            )
          })}
        </WebView>
      ) : null}
    </View>
  )
}

/** The heading of the group a section is in, such as its organization; `null` for the person's own. */
const ownerOf = (groups: readonly SettingsGroup[], place: SettingsPlace): string | null =>
  place.group === 'you'
    ? null
    : (groups.find((g) => g.sections.some((s) => samePlace(s.place, place)))?.heading ?? null)

const PROFILE: SettingsPlace = { group: 'you', section: 'profile' }

function Frame(props: {
  readonly onWidth: (box: { readonly width: number; readonly height: number }) => void
  readonly title?: string
  /** Who the section acts for, under its title. */
  readonly about?: string | null
  readonly back?: { readonly to: Route; readonly label: string; readonly word: string }
  readonly children?: React.ReactNode
}) {
  const t = useWords()
  return (
    <Room
      title={props.title ?? t('settings:title')}
      crab={null}
      icon="gear"
      views={[]}
      explain="settings-room"
      find={false}
      about={props.about}
      {...(props.back ? { back: props.back } : {})}
    >
      <ScrollView
        style={scrolls}
        contentContainerStyle={styles.body}
        onLayout={(event) => props.onWidth(event.nativeEvent.layout)}
      >
        {props.children}
      </ScrollView>
    </Room>
  )
}

/** The scope of an organization's sections, with the person's role in it. */
function organizationScope(context: SettingsContext, id: string): Scope & { kind: 'organization' } {
  const membership = context.account.organizations.find((o) => o.id === id)
  return {
    kind: 'organization',
    id,
    name: membership?.name ?? context.opened?.name ?? id,
    role: context.account.administrator ? 'owner' : (membership?.role ?? 'viewer'),
  }
}

function Section(props: {
  readonly place: SettingsPlace
  readonly agentId: string | null
  readonly skillId: string | null
  readonly context: SettingsContext
  readonly instance: Resource<InstanceSettingsView | null>
  readonly onSignOut: (() => void) | null
  readonly onLeftAdministration: () => Promise<void>
}) {
  const t = useWords()
  const { place, context } = props
  const account: AccountView = context.account
  switch (place.group) {
    case 'you': {
      const you: Scope = { kind: 'person' }
      switch (place.section) {
        case 'profile':
          return (
            <Profile
              account={account}
              onSignOut={props.onSignOut}
              singlePerson={context.singlePerson}
            />
          )
        case 'appearance':
          return <Appearance />
        case 'sign-in':
          return <SignInWays account={account} />
        case 'wicamarades':
          return (
            <Wicamarades
              key={`${props.agentId} ${props.skillId}`}
              opened={props.agentId}
              skill={props.skillId}
            />
          )
        case 'models':
          return (
            <>
              <Models scope={you} singlePerson={context.singlePerson} />
              <DefaultModel scope={you} />
            </>
          )
        case 'connectors':
          return <Connectors scope={you} account={account} singlePerson={context.singlePerson} />
        case 'skills':
          return <Skills scope={you} account={account} />
        case 'machines':
          return <Machines account={account} />
        case 'notifications':
          return <Notifications />
        case 'permissions':
          return <YourPermissions />
        case 'programs':
          return <Programs />
        case 'known':
          return <Known />
        case 'data':
          return <YourData singlePerson={context.singlePerson} signedInAt={account.signedInAt} />
      }
      break
    }
    case 'organization': {
      const scope = organizationScope(context, place.organizationId)
      const member = context.account.organizations.find((o) => o.id === place.organizationId)
      switch (place.section) {
        case 'members':
          return <Members scope={scope} ownRole={member?.role ?? null} account={account} />
        case 'connectors':
          return <Connectors key={scope.id} scope={scope} account={account} />
        case 'skills':
          return <Skills key={scope.id} scope={scope} account={account} />
        case 'models':
          return (
            <>
              <Models key={scope.id} scope={scope} />
              <DefaultModel key={`default-${scope.id}`} scope={scope} />
            </>
          )
        case 'usage-limits':
          return <UsageLimits key={scope.id} scope={scope} />
        case 'permissions':
          return <OrganizationPermissions key={scope.id} organizationId={scope.id} />
      }
      break
    }
    case 'wica': {
      const instance: Scope = { kind: 'instance' }
      const { several } = context
      /** A part of the section made of the settings of this Wica, once they are read. */
      const set = (part: (section: InstanceSection) => React.ReactNode) => (
        <Loaded resource={props.instance} label={t('settings:wicaLoading')}>
          {(settings) =>
            settings === null ? null : part({ settings, reload: props.instance.reload })
          }
        </Loaded>
      )
      switch (place.section) {
        case 'accounts':
          return <Accounts self={account.id} onLeft={props.onLeftAdministration} />
        case 'sign-in':
          return set((it) => <PeopleSignIn {...it} />)
        case 'organizations':
          return <Organizations />
        case 'models':
          return several ? (
            <>
              <Models scope={instance} />
              <DefaultModel scope={instance} />
              {set((it) => (
                <>
                  <OwnModel {...it} />
                  <OfferedProviders {...it} />
                </>
              ))}
            </>
          ) : (
            set((it) => <Subscriptions {...it} />)
          )
        case 'connectors':
          return several ? (
            <>
              <Connectors scope={instance} account={account} />
              <Heading level={3}>{t('settings:servicesToRegister')}</Heading>
              <P>{registered()}</P>
              {set((it) => (
                <RegisteredServices {...it} />
              ))}
            </>
          ) : (
            <>
              <Description>{registeredAlone()}</Description>
              {set((it) => (
                <RegisteredServices {...it} />
              ))}
            </>
          )
        case 'skills':
          return <Skills scope={instance} account={account} />
        case 'usage-limits':
          return several ? (
            <>
              <UsageLimits scope={instance} />
              <Heading level={3}>{t('settings:otherLimits')}</Heading>
              {set((it) => (
                <Limits {...it} />
              ))}
            </>
          ) : (
            <>
              <Description>{t('settings:aloneLimits')}</Description>
              {set((it) => (
                <>
                  <Limits {...it} />
                  <FileSize {...it} />
                  <PersonFiles {...it} />
                </>
              ))}
            </>
          )
        case 'permissions':
          return <InstancePermissions />
        case 'email':
          return set((it) => <Email {...it} />)
        case 'search':
          return set((it) => <HistorySearch {...it} />)
        case 'files':
          return set((it) => <Files {...it} />)
      }
    }
  }
  return null
}

/** What the services that need a registration are, for whoever sets one up. */
const registered = () => say('settings:registered')
const registeredAlone = () => say('settings:registeredAlone')

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space[6],
    paddingVertical: space[6],
    paddingHorizontal: space[4],
  },
  nav: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 220,
    gap: space[4],
    paddingRight: space[4],
    borderRightWidth: 1,
    borderColor: color.line,
  },
  // Alone on a narrow screen, the list takes the width and needs no line beside it.
  navAlone: { flexBasis: '100%', paddingRight: 0, borderRightWidth: 0 },
  back: {
    ...text.cue,
    display: 'flex',
    alignItems: 'center',
    minHeight: 44,
    flexBasis: '100%',
    textDecorationLine: 'none',
  },
  group: { gap: space[1] },
  // Folded names follow one another as the lines of one list, not as groups of their own.
  folding: { marginTop: -space[4] + space[1] },
  groupHeading: { ...text.cue, paddingHorizontal: space[3] },
  role: { ...text.aside, fontSize: 15 },
  version: { ...text.aside, paddingHorizontal: space[3] },
  content: { flexGrow: 1, flexShrink: 1, flexBasis: 320, maxWidth: 760, gap: space[4] },
})
