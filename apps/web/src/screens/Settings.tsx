// The person's settings, one section at a time, each at its own address.

import { Button } from '@workers-intelligence-commons/components'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Link } from '../Link.tsx'
import type { SettingsSection } from '../navigation.ts'
import { Connectors } from '../settings/Connectors.tsx'
import { Contributor } from '../settings/Contributor.tsx'
import { Machines } from '../settings/Machines.tsx'
import { Notifications } from '../settings/Notifications.tsx'
import { Organizations } from '../settings/Organizations.tsx'
import { Permissions } from '../settings/Permissions.tsx'
import { Secrets } from '../settings/Secrets.tsx'
import { Heading, P, Page, TopBar } from '../ui/kit.tsx'
import { color, space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'

const TITLES: Record<SettingsSection, string> = {
  account: 'Account',
  connectors: 'Connectors',
  machines: 'Machines',
  secrets: 'Secrets',
  notifications: 'Notifications',
  permissions: 'Permissions',
  contributor: 'Contributing',
  organizations: 'Members and roles',
}

export function Settings(props: {
  readonly section: SettingsSection
  readonly name: string
  readonly onSignOut: () => void
}) {
  return (
    <Page>
      <TopBar title="Settings" />
      <ScrollView style={styles.fill} contentContainerStyle={styles.body}>
        <WebView role="navigation" aria-label="Sections" style={styles.nav}>
          <WebView role="list">
            {(Object.keys(TITLES) as SettingsSection[]).map((section) => {
              const current = section === props.section
              return (
                <WebView role="listitem" key={section}>
                  <Link
                    to={{ page: 'settings', section }}
                    current={current}
                    style={[styles.navLink, current ? styles.navCurrent : null]}
                  >
                    {TITLES[section]}
                  </Link>
                </WebView>
              )
            })}
          </WebView>
        </WebView>
        <View style={styles.content}>
          <Heading level={2}>{TITLES[props.section]}</Heading>
          <Section {...props} />
        </View>
      </ScrollView>
    </Page>
  )
}

function Section(props: {
  readonly section: SettingsSection
  readonly name: string
  readonly onSignOut: () => void
}) {
  switch (props.section) {
    case 'account':
      return (
        <>
          <P>
            You are signed in as{' '}
            <WebText role="strong" style={styles.strong}>
              {props.name}
            </WebText>
            .
          </P>
          <View style={styles.start}>
            <Button onClick={props.onSignOut}>Sign out</Button>
          </View>
        </>
      )
    case 'connectors':
      return <Connectors />
    case 'machines':
      return <Machines />
    case 'secrets':
      return <Secrets />
    case 'notifications':
      return <Notifications />
    case 'permissions':
      return <Permissions />
    case 'contributor':
      return <Contributor />
    case 'organizations':
      return <Organizations />
  }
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
  nav: { width: 200, paddingRight: space[4], borderRightWidth: 1, borderColor: color.line },
  navLink: {
    ...text.cue,
    display: 'flex',
    fontSize: 15,
    lineHeight: 20,
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    textDecorationLine: 'none',
  },
  navCurrent: { backgroundColor: color.ochre, color: color.onOchre },
  content: { flexGrow: 1, flexShrink: 1, flexBasis: 320, maxWidth: 760, gap: space[4] },
  start: { alignItems: 'flex-start' },
  strong: { fontWeight: '700' },
})
