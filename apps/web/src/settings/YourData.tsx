// What the person's account holds: they download it, see what they gave to the commons and the
// texts they accepted, and delete the account (ADR 0027), which erases what they own.

import {
  useAgents,
  useConversations,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { OutLink } from '../Link.tsx'
import { Aside, Empty, Heading, Ledger, P, Row, RowItem, Rows, Spacer, Stack } from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, DangerButton, Fold, Loaded, useChanges } from './frame.tsx'
import { dateText } from './tree.ts'
import { basePath } from '../navigation.ts'

export function YourData(props: {
  readonly official: boolean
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
        <P>Everything in your account, in one file. No key or password is in it.</P>
        <Fold more title="What is in it">
          <P>
            Your account, your conversations with their messages, your skills, Connectors, rules and
            settings.
          </P>
        </Fold>
        <Row>
          <OutLink href={client.exportAddress()} button="ink">
            Download my data
          </OutLink>
        </Row>
      </Stack>
      {props.official ? (
        <>
          <Given />
          <Accepted />
        </>
      ) : null}
      <DeleteAccount singlePerson={props.singlePerson} signedInAt={props.signedInAt} />
    </Stack>
  )
}

/** The conversations the person gave to the commons, by their title. */
function Given() {
  const contributions = useResource((c) => c.contributions())
  const { agents, children } = useAgents()
  const { conversations } = useConversations()
  const titles = new Map<string, string>([
    ...agents.map((a) => [a.id, a.name] as const),
    ...[...children.values()].flat().map((a) => [a.id, a.name] as const),
    ...conversations.map((c) => [c.id, c.title] as const),
  ])
  return (
    <Stack>
      <Heading level={3}>Given to the commons</Heading>
      <Loaded resource={contributions} label="Loading what you gave to the commons">
        {({ contributions: list }) =>
          list.length === 0 ? (
            <Empty>No conversation of yours is in the commons.</Empty>
          ) : (
            <Rows>
              {list.map((given) => (
                <RowItem key={given.conversationId}>
                  <WebText style={text.cue}>
                    {titles.get(given.conversationId) || 'Untitled'}
                  </WebText>
                  <Spacer />
                  <Aside>Given on {dateText(given.contributedAt)}</Aside>
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
    </Stack>
  )
}

/** The texts of the association the person accepted, at their version. */
function Accepted() {
  const answers = useResource((c) => c.consentAnswers())
  const contributor = useResource((c) => c.contributor())
  const titleOf = (consentId: string) =>
    contributor.state === 'ready' &&
    contributor.value.shown &&
    contributor.value.text.id === consentId
      ? contributor.value.text.title
      : consentId
  return (
    <Stack>
      <Heading level={3}>Texts you accepted</Heading>
      <Loaded resource={answers} label="Loading the texts you accepted">
        {({ answers: list }) =>
          list.length === 0 ? (
            <Empty>No text yet.</Empty>
          ) : (
            <Rows>
              {list.map((answer) => (
                <RowItem key={`${answer.consentId}/${answer.version}`}>
                  <WebText style={text.cue}>{titleOf(answer.consentId)}</WebText>
                  <Aside>Version {answer.version}</Aside>
                  <Spacer />
                  <Aside>Accepted on {dateText(answer.acceptedAt)}</Aside>
                </RowItem>
              ))}
            </Rows>
          )
        }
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
  const { agents, children } = useAgents()
  const { conversations } = useConversations()
  const count = agents.length + [...children.values()].flat().length + conversations.length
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
    if (done !== null) location.assign(`${basePath()}/sign-in`)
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
        <P>
          Your conversations, Wicamarades, skills, Connectors and keys. Conversations you gave to
          the commons stay in the commons.
        </P>
      </Fold>
      {signInFirst && props.singlePerson ? (
        <>
          <P>First open Wica again the way you started it, then come back here within 5 minutes.</P>
          <Fold more title="Why, and how">
            <P>
              It keeps anyone else at this computer from deleting your account. On the computer that
              runs Wica, the command <Ledger>wica start</Ledger> opens it again.
            </P>
          </Fold>
        </>
      ) : signInFirst ? (
        <>
          <P>Sign in again first, then delete your account within 5 minutes.</P>
          <Row>
            <Button onClick={signInAgain}>Sign in again</Button>
          </Row>
        </>
      ) : null}
      {signInFirst ? null : (
        <Row>
          <DangerButton onClick={() => (fresh() ? setAsking(true) : setSignInFirst(true))}>
            Delete my account
          </DangerButton>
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
