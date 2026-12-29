// Who may create an account on this Wica, for its administrators (ADR 0036): anyone who reaches
// it, or only the addresses they invite.

import type { SignUpView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Switch, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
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
  const rule = useResource((c) => c.signUp())
  return (
    <Loaded resource={rule} label="Loading who may create an account">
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
      <Heading level={3}>Who may create an account</Heading>
      <Switch
        label={
          props.bySso
            ? 'Everyone your SSO signs in can have an account'
            : 'Anyone who reaches this Wica can create an account'
        }
        hint={
          mode === 'open'
            ? props.bySso
              ? 'Fit for the SSO of your company. Turn it off if anyone can make an account there.'
              : 'Anyone who finds the address of this Wica can join and use its models.'
            : 'Only the addresses you invite below, and the guests you accept, can create an account, once each.'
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
              label="Invite an email address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              {...submitOnEnter(() => void invite())}
            />
            <Button
              busy={changes.on('')}
              disabled={changes.busy || !email.trim()}
              onClick={() => void invite()}
              label="Invite"
            />
          </Row>
          {invitations.length > 0 ? (
            <Rows>
              {invitations.map((invitation) => (
                <RowItem key={invitation.email}>
                  <RowWords>
                    <WebText style={text.cue}>{invitation.email}</WebText>
                    <Aside>Invited on {dateText(invitation.invitedAt)}</Aside>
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
                    label="Withdraw"
                  />
                </RowItem>
              ))}
            </Rows>
          ) : (
            <Help>Nobody is invited and waiting to create an account.</Help>
          )}
        </>
      ) : null}
      <Failure>{changes.failure}</Failure>
    </Stack>
  )
}
