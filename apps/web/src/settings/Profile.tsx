// Who the person is on this Wica: their name and their username, which they change, and their
// organizations.

import type { AccountView } from '@workers-intelligence-commons/wica-client'
import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { Link } from '../Link.tsx'
import { usernameIn } from '../people/ShareWindow.tsx'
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
  const t = useWords()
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
      changes.setFailure(t('settings:nameNotSaved'))
      return
    }
    void changes
      .run(
        () => client.rename(trimmed),
        (failure) =>
          failure._tag === 'UnexpectedResponse' && failure.status === 400
            ? t('settings:nameNotSaved')
            : null,
      )
      .then((done) => {
        setSaved(done !== null)
        if (done !== null) setKept(trimmed)
      })
  }
  return (
    <Stack>
      {account.administrator ? <Help>{t('settings:administers')}</Help> : null}
      <TextInput
        label={t('settings:name')}
        hint={props.singlePerson ? t('settings:nameAlone') : t('settings:nameSeen')}
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          setSaved(false)
        }}
        maxLength={100}
        {...submitOnEnter(save)}
      />
      <Failure>{changes.failure}</Failure>
      <WebView role="status">{saved ? <Aside>{t('settings:saved')}</Aside> : null}</WebView>
      <Row>
        <Button
          variant={changed ? 'primary' : 'ink'}
          busy={changes.busy}
          disabled={!changed}
          onClick={save}
          label={t('settings:save')}
        />
      </Row>
      {props.singlePerson ? null : <Username />}
      {account.organizations.length === 0 ? null : (
        <>
          <Heading level={3}>{t('settings:yourOrganizations')}</Heading>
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
          <Button onClick={props.onSignOut} label={t('settings:signOut')} />
        </Row>
      )}
    </Stack>
  )
}

/** The name others find the person by (ADR 0085), which Wica gave and they may change. */
function Username() {
  const t = useWords()
  const client = useWicaClient()
  const { around, reload } = useAround()
  const [typed, setTyped] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const changes = useChanges()
  const kept = around?.me.username
  if (kept === undefined || kept === null) return null
  const value = typed ?? `@${kept}`
  const username = usernameIn(value)
  const save = () => {
    if (changes.busy || username === '' || username === kept) return
    setSaid('')
    void changes
      .run(
        () => client.changeUsername(username),
        (failure) => ('reason' in failure && failure.reason ? failure.reason : null),
      )
      .then(async (done) => {
        if (done === null) return
        setSaid(t('settings:usernameSaved', { username: done.username }))
        await reload()
        setTyped(null)
      })
  }
  return (
    <>
      <TextInput
        label={t('settings:username')}
        hint={t('settings:usernameHint')}
        value={value}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={60}
        onChange={(e) => {
          setTyped(e.target.value)
          setSaid('')
        }}
        {...submitOnEnter(save)}
      />
      <Failure>{changes.failure}</Failure>
      <WebView role="status">{said === '' ? null : <Aside>{said}</Aside>}</WebView>
      <Row>
        <Button
          variant="ink"
          busy={changes.busy}
          disabled={username === '' || username === kept}
          onClick={save}
          label={t('settings:usernameSave')}
        />
      </Row>
    </>
  )
}
