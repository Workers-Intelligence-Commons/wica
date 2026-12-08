// The ways the person signs in (ADR 0016): they add a second one, so that one that stops working
// does not lock them out, and remove one as long as another stays.

import type { IdentityView, SignInMethodView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  AccountField,
  Button,
  NewPasswordField,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import {
  Aside,
  Empty,
  Failure,
  OptionButton,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, Description, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'

export function SignInWays(props: { readonly name: string }) {
  const client = useWicaClient()
  const identities = useResource((c) => c.identities())
  const methods = useResource((c) => c.signInMethods())
  const removal = useConfirm(
    (identity: IdentityView) => client.removeIdentity(identity),
    identities.reload,
  )
  const [adding, setAdding] = useState(false)
  const labelOf = (provider: string) =>
    methods.state === 'ready'
      ? (methods.value.methods.find((m) => m.id === provider)?.label ?? provider)
      : provider
  return (
    <Stack>
      <Description>
        The ways you sign in to this Wica. Add a second one so you can still sign in if one stops
        working.
      </Description>
      <Loaded resource={identities} label="Loading your ways to sign in">
        {({ identities: ways }) => (
          <>
            <Rows>
              {ways.map((identity) => (
                <RowItem key={`${identity.provider}/${identity.subject}`}>
                  <WebText style={text.cue}>{labelOf(identity.provider)}</WebText>
                  <Spacer />
                  <Button variant="quiet" onClick={() => removal.ask(identity)}>
                    Remove
                  </Button>
                </RowItem>
              ))}
            </Rows>
            <Confirm
              {...removal.props}
              title="Remove a way to sign in"
              question={`Remove ${removal.asked ? labelOf(removal.asked.provider) : ''}? You can no longer sign in with it.`}
            />
            {methods.state === 'ready' ? (
              <AddWay
                methods={methods.value.methods.filter(
                  (m) => !ways.some((identity) => identity.provider === m.id),
                )}
                name={props.name}
                open={adding}
                onOpen={setAdding}
              />
            ) : null}
          </>
        )}
      </Loaded>
    </Stack>
  )
}

/** Adds a way: the next sign-in with it, in this browser, adds it to the person. */
function AddWay(props: {
  readonly methods: readonly SignInMethodView[]
  readonly name: string
  readonly open: boolean
  readonly onOpen: (open: boolean) => void
}) {
  const client = useWicaClient()
  const changes = useChanges()
  const [chosen, setChosen] = useState<SignInMethodView | null>(null)
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [sent, setSent] = useState(false)

  if (!props.open)
    return (
      <Row>
        <Button onClick={() => props.onOpen(true)}>Add a way to sign in</Button>
      </Row>
    )
  if (props.methods.length === 0)
    return <Empty>You already use every way this Wica offers to sign in.</Empty>

  const choose = async (method: SignInMethodView) => {
    const linked = await changes.run(() => client.linkSignIn(method.id))
    if (linked === null) return
    // A sign-in on another site goes there, and comes back with the way added.
    if (method.flow === 'redirect') location.assign(client.signInAddress(method.id))
    else setChosen(method)
  }
  const send = async () => {
    if (chosen === null || changes.busy || !account.trim() || !password) return
    const signedIn = await changes.run(() =>
      chosen.flow === 'accounts'
        ? client.signUpWithEmail(chosen.id, props.name, account.trim(), password)
        : client.signInWithPassword(chosen.id, account.trim(), password),
    )
    // The list reads again with the way added, or, after an email link, once it is opened.
    if (signedIn !== null && !chosen.emailLinks) location.reload()
    if (signedIn !== null && chosen.emailLinks) setSent(true)
  }

  return (
    <Panel label="Add a way to sign in">
      {chosen === null ? (
        props.methods.map((method) => (
          <OptionButton
            key={method.id}
            label={method.label}
            disabled={changes.busy}
            onPress={() => void choose(method)}
          />
        ))
      ) : (
        <>
          <WebText style={text.cue}>{chosen.label}</WebText>
          {chosen.flow === 'accounts' ? (
            <AccountField
              label="Email address"
              creating
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            />
          ) : (
            <TextInput
              label="Username"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            />
          )}
          <NewPasswordField
            label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...submitOnEnter(() => void send())}
          />
          {chosen.emailLinks ? (
            <Aside>
              {sent
                ? `Wica sent a link to ${account.trim()}. Open it in this browser to finish.`
                : 'Wica sends a link to this address: open it to finish.'}
            </Aside>
          ) : null}
          <Row>
            <Button variant="primary" disabled={changes.busy} onClick={() => void send()}>
              Add
            </Button>
          </Row>
        </>
      )}
      <Failure>{changes.failure}</Failure>
      <Row>
        <Button
          variant="quiet"
          onClick={() => {
            setChosen(null)
            props.onOpen(false)
          }}
        >
          Cancel
        </Button>
      </Row>
    </Panel>
  )
}
