// The person's settings, one section at a time, each at its own address.

import { Button, Notice } from '@workers-intelligence-commons/components'
import { Link } from '../Link.tsx'
import type { SettingsSection } from '../navigation.ts'
import { Contributor } from '../settings/Contributor.tsx'
import { Machines } from '../settings/Machines.tsx'
import { Notifications } from '../settings/Notifications.tsx'
import { Permissions } from '../settings/Permissions.tsx'
import { Secrets } from '../settings/Secrets.tsx'

const TITLES: Record<SettingsSection, string> = {
  account: 'Account',
  connectors: 'Connectors',
  machines: 'Machines',
  secrets: 'Secrets',
  notifications: 'Notifications',
  permissions: 'Permissions',
  contributor: 'Contributing',
}

export function Settings(props: {
  readonly section: SettingsSection
  readonly name: string
  readonly onSignOut: () => void
}) {
  return (
    <section className="page settings">
      <header className="topbar">
        <h1>Settings</h1>
      </header>
      <div className="settings-body">
        <nav className="settings-nav" aria-label="Sections">
          <ul>
            {(Object.keys(TITLES) as SettingsSection[]).map((section) => (
              <li key={section}>
                <Link
                  className="wic-focus"
                  aria-current={section === props.section ? 'page' : undefined}
                  to={{ page: 'settings', section }}
                >
                  {TITLES[section]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="settings-content">
          <h2>{TITLES[props.section]}</h2>
          <Section {...props} />
        </div>
      </div>
    </section>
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
        <div className="settings-section">
          <p>
            You are signed in as <strong>{props.name}</strong>.
          </p>
          <Button onClick={props.onSignOut}>Sign out</Button>
        </div>
      )
    case 'connectors':
      return (
        <div className="settings-section">
          <p>
            Connectors are remote MCP servers you connect, such as Notion, whose tools your agents
            use.
          </p>
          <Notice title="Not on this hub yet">
            <p>This hub does not manage Connectors yet.</p>
          </Notice>
        </div>
      )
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
  }
}
