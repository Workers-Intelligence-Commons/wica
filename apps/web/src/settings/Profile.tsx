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
  Row,
  RowItem,
  Rows,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { useChanges } from './frame.tsx'
import { ROLE_TITLES } from './tree.ts'

export function Profile(props: {
  readonly account: AccountView
  /** `null` where no one signs out, on a Wica that runs for one person. */
  readonly onSignOut: (() => void) | null
  /** On a Wica for one person, nobody else sees the name. */
  readonly singlePerson: boolean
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
