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
import { text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, DangerButton, Loaded, useChanges } from './frame.tsx'
import { dateText } from './tree.ts'
import { basePath } from '../navigation.ts'

export function YourData(props: {
  readonly official: boolean
  readonly singlePerson: boolean
  /** When the person signed in to this session, from their account. */
  readonly signedInAt: string | null
}) {
  const client = useWicaClient()
  return (
    <Stack>
      <Heading level={3}>Download</Heading>
      <P>
        One file with your account, your conversations with their messages, your skills, Connectors,
        rules and settings. It holds no key, password or token.
      </P>
      <Row>
        <OutLink href={client.exportAddress()} button="ink">
          Download my data
        </OutLink>
      </Row>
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
    <>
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
    </>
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
    <>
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
    </>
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
    <>
      <Heading level={3}>Delete your account</Heading>
      <P>
        Deleting your account erases your conversations, agents, skills, Connectors and keys.
        Conversations you gave to the commons stay in the commons. This cannot be undone.
      </P>
      {signInFirst && props.singlePerson ? (
        <P>
          Open Wica again first: run <Ledger>wica start</Ledger> in a terminal on this computer. You
          can then delete your account during 5 minutes.
        </P>
      ) : signInFirst ? (
        <>
          <P>
            Sign in again first: you can delete your account during 5 minutes after you sign in.
          </P>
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
    </>
  )
}
