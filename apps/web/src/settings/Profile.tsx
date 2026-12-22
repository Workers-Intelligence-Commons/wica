// Who the person is on this Wica: their name, which they change, and their organizations.

import type { AccountView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Link } from '../Link.tsx'
import {
  Aside,
  Failure,
  Heading,
  Help,
  P,
  Row,
  RowItem,
  Rows,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { Panel, useChanges } from './frame.tsx'
import { ROLE_TITLES } from './tree.ts'

export function Profile(props: {
  readonly account: AccountView
  /** `null` where no one signs out, on a Wica that runs for one person. */
  readonly onSignOut: (() => void) | null
  /** On a Wica for one person, nobody else sees the name. */
  readonly singlePerson: boolean
  readonly onBecameAdministrator: () => Promise<void>
}) {
  const client = useWicaClient()
  const { account } = props
  const [name, setName] = useState(account.name)
  const [saved, setSaved] = useState(false)
  // The name Wica holds: Save leads only once the field says something else.
  const [kept, setKept] = useState(account.name)
  const changed = name.trim() !== kept
  const changes = useChanges()
  const save = () => {
    if (changes.busy) return
    setSaved(false)
    const trimmed = name.trim()
    if (trimmed.length < 1 || trimmed.length > 100) {
      changes.setFailure('Your name was not saved. Use 1 to 100 characters.')
      return
    }
    void changes
      .run(
        () => client.rename(trimmed),
        (failure) =>
          failure._tag === 'UnexpectedResponse' && failure.status === 400
            ? 'Your name was not saved. Use 1 to 100 characters.'
            : null,
      )
      .then((done) => {
        setSaved(done !== null)
        if (done !== null) setKept(trimmed)
      })
  }
  return (
    <Stack>
      {account.administrator ? <Help>You administer this Wica.</Help> : null}
      <TextInput
        label="Name"
        hint={props.singlePerson ? 'Your name in Wica.' : 'How other people on this Wica see you.'}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setSaved(false)
        }}
        maxLength={100}
        {...submitOnEnter(save)}
      />
      <Failure>{changes.failure}</Failure>
      <WebView role="status">{saved ? <Aside>Saved.</Aside> : null}</WebView>
      <Row>
        <Button
          variant={changed ? 'primary' : 'ink'}
          busy={changes.busy}
          disabled={!changed}
          onClick={save}
          label="Save"
        />
      </Row>
      {account.administrator || props.singlePerson ? null : (
        <SetupToken onDone={props.onBecameAdministrator} />
      )}
      {account.organizations.length === 0 ? null : (
        <>
          <Heading level={3}>Your organizations</Heading>
          <Rows>
            {account.organizations.map((organization) => (
              <RowItem key={organization.id}>
                <Link
                  to={{
                    page: 'settings',
                    place: {
                      group: 'organization',
                      organizationId: organization.id,
                      section: 'members',
                    },
                  }}
                  style={text.cue}
                >
                  {organization.name}
                </Link>
                <WebText style={text.aside}>{ROLE_TITLES[organization.role]}</WebText>
              </RowItem>
            ))}
          </Rows>
        </>
      )}
      {props.onSignOut === null ? null : (
        <Row>
          <Button onClick={props.onSignOut} label="Sign out" />
        </Row>
      )}
    </Stack>
  )
}

/**
 * The setup token a new Wica prints in its log until someone administers it (ADR 0040): whoever
 * runs the server gives it here, once, and becomes this Wica's administrator.
 */
function SetupToken(props: { readonly onDone: () => Promise<void> }) {
  const client = useWicaClient()
  const [token, setToken] = useState('')
  const changes = useChanges()
  const send = () => {
    if (changes.busy || !token.trim()) return
    void changes
      .run(
        () => client.useSetupToken(token.trim()),
        (failure) =>
          failure._tag === 'InvalidSetupToken'
            ? 'This setup token is not valid, or it was used already. A new Wica prints a new one in its log when it starts.'
            : null,
      )
      .then((done) => (done === null ? undefined : props.onDone()))
  }
  return (
    <Panel label="Set up this Wica">
      <Heading level={3}>Set up this Wica</Heading>
      <P>
        If you run this Wica, its log shows a setup token until someone administers it. Give it here
        to become its administrator.
      </P>
      <TextInput
        label="Setup token"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        {...submitOnEnter(send)}
      />
      <Failure>{changes.failure}</Failure>
      <Row>
        <Button
          busy={changes.busy}
          disabled={!token.trim()}
          onClick={send}
          label="Become the administrator"
        />
      </Row>
    </Panel>
  )
}
