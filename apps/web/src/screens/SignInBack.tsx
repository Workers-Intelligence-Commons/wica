// The page a model provider sends the browser back to after a sign-in: it says how the sign-in
// ended and what to do next. The browser may come back without the person's session, as on
// 127.0.0.1, so the page asks Wica with the sign-in's state alone.

import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { useResource } from '@workers-intelligence-commons/wica-react'
import { useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { describe, signInBackWords } from '../failures.ts'
import { Blocking } from '../rooms/HouseCrab.tsx'
import { LinkButton } from '../Link.tsx'
import { Heading, P, Row, Standalone, WicaMark } from '../ui/kit.tsx'

/**
 * Closes the tab the provider sent the browser back to. The tab the person came from is still in
 * what they were doing, so this tab only asks to go; a browser may refuse to close a tab that a
 * link opened, and then the page says so.
 */
function CloseTab() {
  const t = useWords()
  const [refused, setRefused] = useState(false)
  return (
    <>
      <Row>
        <Button
          variant="primary"
          onClick={() => {
            window.close()
            // A tab that closes takes the page with it, so this runs only when it stayed open.
            setTimeout(() => setRefused(true), 300)
          }}
          label={t('signing:closeTab')}
        />
      </Row>
      {refused ? <P>{t('signing:tabStays')}</P> : null}
    </>
  )
}

export function SignInBack(props: { readonly state: string }) {
  const t = useWords()
  const back = useResource((client) => client.modelSignInBack(props.state), props.state)
  if (back.state === 'loading')
    return (
      <Standalone>
        <WicaMark height={56} />
        <Skeleton lines={3} label={t('signing:readingEnd')} />
      </Standalone>
    )
  if (back.state === 'failed' && back.failure._tag !== 'UnknownSignIn')
    return (
      <Standalone>
        <WicaMark height={56} />
        <Blocking
          title={t('signing:noAnswer')}
          action={
            <Button
              variant="primary"
              onClick={() => void back.reload()}
              label={t('common:tryAgain')}
            />
          }
        >
          {describe(back.failure)}
        </Blocking>
      </Standalone>
    )
  const words = signInBackWords(back.state === 'ready' ? back.value : null)
  return (
    <Standalone>
      <WicaMark height={56} />
      {words.failed ? (
        <Blocking
          title={words.title}
          action={<LinkButton look="primary" to={{ page: 'home' }} label={t('signing:goToWica')} />}
        >{`${words.said} ${words.next}`}</Blocking>
      ) : (
        <>
          <Heading>{words.title}</Heading>
          <P>{words.said}</P>
          <P>{words.next}</P>
          {back.state === 'ready' && back.value.end?.type === 'done' ? (
            <CloseTab />
          ) : (
            <Row>
              <LinkButton look="primary" to={{ page: 'home' }} label={t('signing:goToWica')} />
            </Row>
          )}
        </>
      )}
    </Standalone>
  )
}
