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
import { numbers } from '../language/format.ts'
import { useWords } from '../language/i18n.ts'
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
  const t = useWords()
  const client = useWicaClient()
  // Each part stands apart from the next, so that a button never touches the next heading.
  return (
    <Stack gap={space[8]}>
      <Stack>
        <Heading level={3}>{t('settings:download')}</Heading>
        <P>{t('settings:downloadWhat')}</P>
        <Fold more title={t('settings:whatIsIn')}>
          <P>{t('settings:whatIsInIt')}</P>
        </Fold>
        <Row>
          <OutButton href={client.exportAddress()} look="ink" label={t('settings:downloadMine')} />
        </Row>
      </Stack>
      <FileSpace />
      <Accepted />
      <DeleteAccount singlePerson={props.singlePerson} signedInAt={props.signedInAt} />
    </Stack>
  )
}

const megabytes = numbers({ maximumFractionDigits: 1 })

/** What the person's files take, where this Wica limits it (ADR 0110); nothing where it does not. */
function FileSpace() {
  const t = useWords()
  const found = useResource((c) => c.fileSpace())
  // On most Wicas there is no limit, and a title would come and go.
  if (found.state === 'loading') return null
  if (found.state === 'ready' && found.value.space === null) return null
  return (
    <Stack>
      <Heading level={3}>{t('settings:yourFiles')}</Heading>
      <Loaded resource={found} label={t('settings:yourFilesLoading')}>
        {({ space: taken }) =>
          taken === null ? null : (
            <>
              <P>
                {t('settings:filesTake', {
                  used: megabytes(taken.used / 1_000_000),
                  most: megabytes(taken.most / 1_000_000),
                })}
              </P>
              <P>{t('settings:filesRoom')}</P>
            </>
          )
        }
      </Loaded>
    </Stack>
  )
}

/** The texts of the association the person accepted, at their version; nothing when there are none. */
function Accepted() {
  const t = useWords()
  const answers = useResource((c) => c.consentAnswers())
  // Nothing shows while it loads: on most Wicas there is no text, and a title would come and go.
  if (answers.state === 'loading') return null
  if (answers.state === 'ready' && answers.value.answers.length === 0) return null
  return (
    <Stack>
      <Heading level={3}>{t('settings:accepted')}</Heading>
      <Loaded resource={answers} label={t('settings:acceptedLoading')}>
        {({ answers: list }) => (
          <Rows>
            {list.map((answer) => (
              <RowItem key={`${answer.consentId}/${answer.version}`}>
                <WebText style={text.cue}>{answer.consentId}</WebText>
                <Aside>{t('settings:textVersion', { version: answer.version })}</Aside>
                <Spacer />
                <Aside>{t('settings:acceptedOn', { date: dateText(answer.acceptedAt) })}</Aside>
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
  const t = useWords()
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
        return failure._tag === 'LastOwner' ? null : t('settings:notDeleted')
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
      <Heading level={3}>{t('settings:deleteAccount')}</Heading>
      <P>{t('settings:deleteWhat')}</P>
      <Fold more title={t('settings:whatIsErased')}>
        <P>{t('settings:whatIsErasedIt')}</P>
      </Fold>
      {signInFirst && props.singlePerson ? (
        <>
          <P>{t('settings:openAgain')}</P>
          <Fold more title={t('settings:whyAndHow')}>
            <P>{t('settings:whyOpenAgain')}</P>
          </Fold>
        </>
      ) : signInFirst ? (
        <>
          <P>{t('settings:signInFirst')}</P>
          <Row>
            <Button onClick={signInAgain} label={t('settings:signInAgain')} />
          </Row>
        </>
      ) : null}
      {signInFirst ? null : (
        <Row>
          <DangerButton
            onClick={() => (fresh() ? setAsking(true) : setSignInFirst(true))}
            label={t('settings:deleteMine')}
          />
        </Row>
      )}
      <Confirm
        open={asking}
        title={t('settings:deleteAccount')}
        action={t('settings:deleteMine')}
        question={t('settings:deleteAsk', { count })}
        busy={changes.busy}
        failure={changes.failure}
        onConfirm={() => void run()}
        onCancel={() => setAsking(false)}
      />
    </Stack>
  )
}
