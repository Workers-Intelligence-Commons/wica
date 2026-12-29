// What the person's account holds: they download it, see the texts they accepted,
// and delete the account (ADR 0027), which erases what they own.

import {
  useAgents,
  useConversations,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { OutButton } from '../Link.tsx'
import { Aside, Heading, P, Row, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, DangerButton, Fold, Loaded, useChanges } from './frame.tsx'
import { dateText } from './tree.ts'
import { leave } from '../forget.ts'
import { basePath } from '../navigation.ts'

export function YourData(props: {
  readonly singlePerson: boolean
  /** When the person signed in to this session, from their account. */
  readonly signedInAt: string | null
}) {
  const client = useWicaClient()
  // Each part stands apart from the next, so that a button never touches the next heading.
  return (
    <Stack gap={space[8]}>
      <Stack>
        <Heading level={3}>Download</Heading>
        <P>Everything in your account, in one ZIP file. No key or password is in it.</P>
        <Fold more title="What is in it">
          <P>
            Your account, your conversations with their messages and their files, your skills,
            Connectors, permissions and settings.
          </P>
        </Fold>
        <Row>
          <OutButton href={client.exportAddress()} look="ink" label="Download my data" />
        </Row>
      </Stack>
      <Accepted />
      <DeleteAccount singlePerson={props.singlePerson} signedInAt={props.signedInAt} />
    </Stack>
  )
}

/** The texts of the association the person accepted, at their version; nothing when there are none. */
function Accepted() {
  const answers = useResource((c) => c.consentAnswers())
  // Nothing shows while it loads: on most Wicas there is no text, and a title would come and go.
  if (answers.state === 'loading') return null
  if (answers.state === 'ready' && answers.value.answers.length === 0) return null
  return (
    <Stack>
      <Heading level={3}>Texts you accepted</Heading>
      <Loaded resource={answers} label="Loading the texts you accepted">
        {({ answers: list }) => (
          <Rows>
            {list.map((answer) => (
              <RowItem key={`${answer.consentId}/${answer.version}`}>
                <WebText style={text.cue}>{answer.consentId}</WebText>
                <Aside>Version {answer.version}</Aside>
                <Spacer />
                <Aside>Accepted on {dateText(answer.acceptedAt)}</Aside>
              </RowItem>
            ))}
          </Rows>
        )}
      </Loaded>
    </Stack>
  )
}

/** How long after a sign-in the person may delete their account, as Wica checks it. */
const FRESH_SIGN_IN_MS = 5 * 60_000

function DeleteAccount(props: {
  readonly singlePerson: boolean
  readonly signedInAt: string | null
}) {
  const client = useWicaClient()
  const { signedInAt } = props
  const fresh = () => signedInAt !== null && Date.now() - Date.parse(signedInAt) < FRESH_SIGN_IN_MS
  const { agents } = useAgents()
  const { conversations } = useConversations()
  const count = agents.length + conversations.length
  const [asking, setAsking] = useState(false)
  // A sign-in older than 5 minutes asks for a new one before the deletion is offered.
  const [signInFirst, setSignInFirst] = useState(() => !fresh())
  const changes = useChanges()
  const run = async () => {
    const done = await changes.run(
      () => client.deleteAccount(),
      (failure) => {
        // A sign-in older than 5 minutes asks for a new one before anything is erased.
        if (failure._tag === 'SignInAgain') {
          setAsking(false)
          setSignInFirst(true)
          return ''
        }
        return failure._tag === 'LastOwner'
          ? null
          : 'Your account was not deleted, and nothing was erased. Try again.'
      },
    )
    if (done === null) return
    await leave(client)
  }
  const signInAgain = () =>
    void client
      .signOut()
      .catch(() => undefined)
      .then(() => location.assign(`${basePath()}/settings/data`))
  return (
    <Stack>
      <Heading level={3}>Delete your account</Heading>
      <P>This erases everything in your account, and cannot be undone.</P>
      <Fold more title="What is erased">
        <P>Your conversations, Wicamarades, skills, Connectors and keys.</P>
      </Fold>
      {signInFirst && props.singlePerson ? (
        <>
          <P>First open Wica again the way you started it, then come back here within 5 minutes.</P>
          <Fold more title="Why, and how">
            <P>
              It keeps anyone else at this computer from deleting your account. Close this window,
              then open Wica from its icon near the clock, or as you open any application.
            </P>
          </Fold>
        </>
      ) : signInFirst ? (
        <>
          <P>Sign in again first, then delete your account within 5 minutes.</P>
          <Row>
            <Button onClick={signInAgain} label="Sign in again" />
          </Row>
        </>
      ) : null}
      {signInFirst ? null : (
        <Row>
          <DangerButton
            onClick={() => (fresh() ? setAsking(true) : setSignInFirst(true))}
            label="Delete my account"
          />
        </Row>
      )}
      <Confirm
        open={asking}
        title="Delete your account"
        action="Delete my account"
        question={`Delete your account and erase ${count} conversations? This cannot be undone.`}
        busy={changes.busy}
        failure={changes.failure}
        onConfirm={() => void run()}
        onCancel={() => setAsking(false)}
      />
    </Stack>
  )
}
