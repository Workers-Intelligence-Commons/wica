// The settings, a room with its wall like every room (the wica-interface skill), grouped by who
// they act for (ADR 0026): the person's own sections, one group per organization they belong to,
// and this Wica for its administrators. Each section has its own address.

import type { AccountView } from '@workers-intelligence-commons/wica-client'
import { useAccount, useResource } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Link } from '../Link.tsx'
import { navigate, type Route, type SettingsPlace } from '../navigation.ts'
import { Accounts } from '../settings/Accounts.tsx'
import { ApiKeys } from '../settings/ApiKeys.tsx'
import { Appearance } from '../settings/Appearance.tsx'
import { Commons } from '../settings/Commons.tsx'
import { Connectors } from '../settings/Connectors.tsx'
import { failureText, type Scope } from '../settings/frame.tsx'
import { Machines } from '../settings/Machines.tsx'
import { Members } from '../settings/Members.tsx'
import { Models } from '../settings/Models.tsx'
import { Notifications } from '../settings/Notifications.tsx'
import { Organizations } from '../settings/Organizations.tsx'
import { Profile } from '../settings/Profile.tsx'
import { SignInWays } from '../settings/SignInWays.tsx'
import { Skills } from '../settings/Skills.tsx'
import {
  InstanceToolApprovals,
  OrganizationToolApprovals,
  ToolApprovals,
} from '../settings/ToolApprovals.tsx'
import { type SettingsContext, sees, settingsTree, titleOf } from '../settings/tree.ts'
import { UsageLimits } from '../settings/UsageLimits.tsx'
import { YourData } from '../settings/YourData.tsx'
import { Room } from '../rooms/Room.tsx'
import { Failure, Heading, HeadingRise, P } from '../ui/kit.tsx'
import { color, space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { WICA_VERSION } from '../version.ts'

/** The version of this Wica, quiet at the end of the list of sections, for a report or a question. */
export const WicaVersion = () => <WebText style={styles.version}>Wica {WICA_VERSION}</WebText>

const samePlace = (a: SettingsPlace, b: SettingsPlace) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Below this width the list of sections and a section do not fit side by side: the page shows
 * the list alone at `/settings`, and a section alone, with a way back to the list, elsewhere.
 */
const SIDE_BY_SIDE = 640

export function Settings(props: {
  readonly place: SettingsPlace
  /** The address named no section. */
  readonly menu: boolean
  readonly onSignOut: (() => void) | null
}) {
  const [width, setWidth] = useState<number | null>(null)
  const narrow = width !== null && width < SIDE_BY_SIDE
  const account = useAccount()
  // Whether Wica runs for one person without sign-in, and whether it is the official one.
  const methods = useResource((client) => client.signInMethods())
  const contributor = useResource((client) => client.contributor())
  const opened = props.place.group === 'organization' ? props.place.organizationId : null
  // An administrator may open an organization they do not belong to: its name comes from it.
  const organization = useResource(
    (client) =>
      opened === null
        ? Promise.resolve({ ok: true as const, value: null })
        : client.organization(opened),
    opened ?? '',
  )

  if (account.state === 'loading' || methods.state === 'loading')
    return (
      <Frame onWidth={setWidth}>
        <Skeleton lines={6} label="Loading your settings" />
      </Frame>
    )
  if (account.state === 'failed')
    return (
      <Frame onWidth={setWidth}>
        <Failure>{failureText(account.failure)}</Failure>
      </Frame>
    )
  const context: SettingsContext = {
    account: account.value,
    singlePerson: methods.state === 'ready' && methods.value.mode === 'single-person',
    official: contributor.state === 'ready' && contributor.value.shown,
    opened:
      organization.state === 'ready' && organization.value !== null
        ? { id: organization.value.id, name: organization.value.name }
        : undefined,
  }
  const groups = settingsTree(context)
  const shown = sees(context, props.place)
  // A section alone on a narrow screen names itself on the wall, whose way back leads to the list.
  const alone = narrow && !props.menu && shown
  return (
    <Frame
      onWidth={setWidth}
      {...(alone
        ? {
            title: titleOf(props.place),
            back: {
              to: { page: 'settings', place: PROFILE, menu: true },
              label: 'Back to all settings',
              word: 'Settings',
            },
          }
        : {})}
    >
      {narrow && !props.menu ? null : (
        <WebView
          role="navigation"
          aria-label="Settings"
          style={[styles.nav, narrow ? styles.navAlone : null]}
        >
          {groups.map((group) => (
            <View key={group.heading ?? 'you'} style={styles.group}>
              {group.heading === null ? null : (
                <WebText role="heading" aria-level={2} style={styles.groupHeading}>
                  {group.heading}
                  {group.role === null ? null : (
                    <WebText style={styles.role}> {group.role}</WebText>
                  )}
                </WebText>
              )}
              <WebView role="list">
                {group.sections.map(({ place, title }) => {
                  const current = samePlace(place, props.place)
                  return (
                    <WebView role="listitem" key={JSON.stringify(place)}>
                      <Link
                        to={{ page: 'settings', place }}
                        current={current}
                        style={[styles.navLink, current ? styles.navCurrent : null]}
                      >
                        {title}
                      </Link>
                    </WebView>
                  )
                })}
              </WebView>
            </View>
          ))}
          <WicaVersion />
        </WebView>
      )}
      {narrow && props.menu ? null : (
        <View style={styles.content}>
          {shown ? (
            <>
              {alone ? null : <Heading level={2}>{titleOf(props.place)}</Heading>}
              <HeadingRise.Provider value={alone ? 1 : 0}>
                <Section
                  place={props.place}
                  context={context}
                  onSignOut={props.onSignOut}
                  onLeftAdministration={async () => {
                    // The person no longer administers this Wica: its group leaves the menu.
                    await account.reload()
                    navigate({ page: 'settings', place: PROFILE })
                  }}
                  onBecameAdministrator={account.reload}
                />
              </HeadingRise.Provider>
            </>
          ) : organization.state === 'loading' ? (
            <Skeleton lines={3} label="Loading the organization" />
          ) : (
            <>
              <Heading level={2}>No such section</Heading>
              <P>
                This section is not one of yours.{' '}
                <Link to={{ page: 'settings', place: PROFILE }}>Go to your profile</Link>.
              </P>
            </>
          )}
        </View>
      )}
    </Frame>
  )
}

const PROFILE: SettingsPlace = { group: 'you', section: 'profile' }

function Frame(props: {
  readonly onWidth: (width: number) => void
  readonly title?: string
  readonly back?: { readonly to: Route; readonly label: string; readonly word: string }
  readonly children?: React.ReactNode
}) {
  return (
    <Room
      title={props.title ?? 'Settings'}
      crab={null}
      icon="gear"
      views={[]}
      explain="settings-room"
      find={false}
      {...(props.back ? { back: props.back } : {})}
    >
      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.body}
        onLayout={(event) => props.onWidth(event.nativeEvent.layout.width)}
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
  readonly context: SettingsContext
  readonly onSignOut: (() => void) | null
  readonly onLeftAdministration: () => Promise<void>
  /** The person gave the setup token: this Wica's group joins the menu. */
  readonly onBecameAdministrator: () => Promise<void>
}) {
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
              onBecameAdministrator={props.onBecameAdministrator}
            />
          )
        case 'appearance':
          return <Appearance />
        case 'sign-in':
          return <SignInWays name={account.name} />
        case 'models':
          return <Models scope={you} singlePerson={context.singlePerson} />
        case 'connectors':
          return <Connectors scope={you} account={account} singlePerson={context.singlePerson} />
        case 'skills':
          return <Skills scope={you} account={account} />
        case 'machines':
          return <Machines account={account} />
        case 'notifications':
          return <Notifications />
        case 'tool-approvals':
          return <ToolApprovals />
        case 'api-keys':
          return <ApiKeys />
        case 'data':
          return (
            <YourData
              official={context.official}
              singlePerson={context.singlePerson}
              signedInAt={account.signedInAt}
            />
          )
        case 'commons':
          return <Commons />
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
          return <Models key={scope.id} scope={scope} />
        case 'usage-limits':
          return <UsageLimits key={scope.id} scope={scope} />
        case 'tool-approvals':
          return <OrganizationToolApprovals key={scope.id} organizationId={scope.id} />
      }
      break
    }
    case 'wica': {
      const instance: Scope = { kind: 'instance' }
      switch (place.section) {
        case 'accounts':
          return <Accounts self={account.id} onLeft={props.onLeftAdministration} />
        case 'organizations':
          return <Organizations />
        case 'models':
          return <Models scope={instance} />
        case 'connectors':
          return <Connectors scope={instance} account={account} />
        case 'skills':
          return <Skills scope={instance} account={account} />
        case 'usage-limits':
          return <UsageLimits scope={instance} />
        case 'tool-approvals':
          return <InstanceToolApprovals />
      }
    }
  }
  return null
}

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
  groupHeading: { ...text.cue, paddingHorizontal: space[3] },
  role: { ...text.aside, fontSize: 15 },
  version: { ...text.aside, paddingHorizontal: space[3] },
  navLink: {
    ...text.cue,
    display: 'flex',
    fontWeight: '400',
    fontSize: 15,
    lineHeight: 20,
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    textDecorationLine: 'none',
  },
  navCurrent: { backgroundColor: color.ochre, color: color.onOchre, fontWeight: '700' },
  content: { flexGrow: 1, flexShrink: 1, flexBasis: 320, maxWidth: 760, gap: space[4] },
})
