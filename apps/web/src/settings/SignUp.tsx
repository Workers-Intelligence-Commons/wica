// Who may create an account on this Wica, for its administrators (ADR 0036): anyone who reaches
// it, or only the addresses they invite.

import type { SignUpView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Switch, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useWords } from '../language/i18n.ts'
import {
  Aside,
  Failure,
  Heading,
  Help,
  Row,
  RowItem,
  RowWords,
  Rows,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Loaded, useChanges } from './frame.tsx'
import { dateText } from './tree.ts'

export function SignUp(props: { readonly bySso: boolean }) {
  const t = useWords()
  const rule = useResource((c) => c.signUp())
  return (
    <Loaded resource={rule} label={t('settings:signUpLoading')}>
      {(value) => <SignUpRule {...props} rule={value} reload={rule.reload} />}
    </Loaded>
  )
}

function SignUpRule(props: {
  /** People come in through an SSO, which has its own accounts. */
  readonly bySso: boolean
  readonly rule: SignUpView
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const changes = useChanges(props.reload)
  const [email, setEmail] = useState('')
  const { mode, invitations } = props.rule
  const invite = async () => {
    const address = email.trim()
    if (changes.busy || !address) return
    if ((await changes.run(() => client.invite(address))) !== null) setEmail('')
  }
  return (
    <Stack>
      <Heading level={3}>{t('settings:whoMayJoin')}</Heading>
      <Switch
        label={props.bySso ? t('settings:ssoJoins') : t('settings:anyoneJoins')}
        hint={
          mode === 'open'
            ? props.bySso
              ? t('settings:ssoJoinsHint')
              : t('settings:anyoneJoinsHint')
            : t('settings:invitedJoin')
        }
        // It turns at once, and turns back if Wica could not do it.
        checked={(mode === 'open') !== changes.on('mode')}
        onChange={() => {
          if (changes.busy) return
          const next = mode === 'open' ? 'invitation' : 'open'
          void changes.run(() => client.setSignUpMode(next), undefined, 'mode')
        }}
      />
      {mode === 'invitation' ? (
        <>
          <Row gap={space[2]}>
            <TextInput
              label={t('settings:inviteAddress')}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              {...submitOnEnter(() => void invite())}
            />
            <Button
              busy={changes.on('')}
              disabled={changes.busy || !email.trim()}
              onClick={() => void invite()}
              label={t('settings:invite')}
            />
          </Row>
          {invitations.length > 0 ? (
            <Rows>
              {invitations.map((invitation) => (
                <RowItem key={invitation.email}>
                  <RowWords>
                    <WebText style={text.cue}>{invitation.email}</WebText>
                    <Aside>
                      {t('settings:invitedOn', { date: dateText(invitation.invitedAt) })}
                    </Aside>
                  </RowWords>
                  <Button
                    variant="quiet"
                    busy={changes.on(invitation.email)}
                    disabled={changes.busy}
                    onClick={() =>
                      void changes.run(
                        () => client.withdrawInvitation(invitation.email),
                        undefined,
                        invitation.email,
                      )
                    }
                    label={t('settings:withdraw')}
                  />
                </RowItem>
              ))}
            </Rows>
          ) : (
            <Help>{t('settings:nobodyInvited')}</Help>
          )}
        </>
      ) : null}
      <Failure>{changes.failure}</Failure>
    </Stack>
  )
}
