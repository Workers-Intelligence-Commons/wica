// Changing what lets someone in takes proof that it is them, when they came in a while ago: whoever
// finds a browser left open could otherwise keep the account (ADR 0081). A passkey or the password
// proves it here; without either, they sign in again.

import type {
  ClientFailure,
  ClientResult,
  MyWaysInView,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, CurrentPasswordField, Dialog } from '@workers-intelligence-commons/components'
import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { say } from '../language/i18n.ts'
import { describe } from '../failures.ts'
import { basePath } from '../navigation.ts'
import { enterWithPasskey, takesPasskeys } from '../signing/passkeys.ts'
import { Failure, P, Row, submitOnEnter } from '../ui/kit.tsx'
import { useFocusFirstField } from '../ui/focus.ts'
import { space } from '../ui/theme.ts'

type Asked = {
  readonly work: (current?: string) => ClientResult<unknown>
  readonly settle: (result: Awaited<ClientResult<unknown>>) => void
}

/** The person gave up proving who they are: nothing changed, and there is nothing to say. */
const GIVEN_UP: ClientFailure = { _tag: 'SignInAgain' }

/**
 * Runs a change, and asks the person to prove who they are when Wica wants it: the change then runs
 * again. `window` is the window that asks, to draw where the changes are made.
 */
export function useProof(personId: string, ways: MyWaysInView | null) {
  const client = useWicaClient()
  const [asked, setAsked] = useState<Asked | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const box = useFocusFirstField(asked !== null)
  const pending = useRef(false)

  const close = (result: Awaited<ClientResult<unknown>>) => {
    pending.current = false
    asked?.settle(result)
    setAsked(null)
    setPassword('')
    setFailure(null)
    setBusy(false)
  }
  const run = async <A,>(work: (current?: string) => ClientResult<A>): ClientResult<A> => {
    const first = await work()
    if (first.ok || first.failure._tag !== 'SignInAgain' || pending.current) return first
    pending.current = true
    return new Promise((settle) =>
      setAsked({ work, settle: settle as (result: Awaited<ClientResult<unknown>>) => void }),
    )
  }
  const again = async (current?: string) => {
    if (asked === null) return
    const done = await asked.work(current)
    if (
      !done.ok &&
      (done.failure._tag === 'WrongPassword' || done.failure._tag === 'TooManyTries')
    ) {
      setBusy(false)
      return setFailure(
        done.failure._tag === 'WrongPassword'
          ? say('settings:notYourPassword')
          : describe(done.failure),
      )
    }
    close(done)
  }
  const byPassword = async () => {
    if (busy || password === '') return
    setBusy(true)
    setFailure(null)
    await again(password)
  }
  const byPasskey = async () => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    const end = await enterWithPasskey(client)
    if (end.state !== 'done') {
      setBusy(false)
      return setFailure(
        end.state === 'left' ? say('settings:noPasskeyUsed') : describe(end.failure),
      )
    }
    // A passkey of another account opened that account here.
    const account = await client.me()
    if (!account.ok || account.value.id !== personId) return location.reload()
    // The passkey opened another session, which is then the one a sign-out has to end (ADR 0105).
    const session = await client.session()
    if (session.ok) client.kept?.write('session', session.value)
    await again()
  }
  const signInAgain = () =>
    void client
      .signOut()
      .catch(() => undefined)
      .then(() => location.assign(`${basePath()}/settings/sign-in`))

  const passkey = (ways?.passkeys.length ?? 0) > 0 && takesPasskeys()
  const hasPassword = (ways?.password ?? null) !== null
  const window = (
    <Dialog
      open={asked !== null}
      onClose={() => close({ ok: false, failure: GIVEN_UP })}
      title={say('settings:isItYou')}
      closeLabel={say('common:close')}
    >
      <View style={styles.window} ref={box as never}>
        <P>{say('settings:isItYouWhy')}</P>
        {passkey ? (
          <Row>
            <Button
              variant="primary"
              busy={busy}
              onClick={() => void byPasskey()}
              label={say('settings:usePasskey')}
            />
          </Row>
        ) : null}
        {hasPassword ? (
          <>
            <CurrentPasswordField
              label={say('settings:yourPassword')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              {...submitOnEnter(() => void byPassword())}
            />
            <Row>
              <Button
                variant={passkey ? 'ink' : 'primary'}
                busy={busy}
                disabled={password === ''}
                onClick={() => void byPassword()}
                label={say('settings:goOn')}
              />
            </Row>
          </>
        ) : null}
        {passkey || hasPassword ? null : (
          <>
            <P>{say('settings:signInWithin')}</P>
            <Row>
              <Button variant="primary" onClick={signInAgain} label={say('settings:signInAgain')} />
            </Row>
          </>
        )}
        <Failure>{failure}</Failure>
      </View>
    </Dialog>
  )
  return { run, window }
}

/** What to say of a change that failed; nothing for one the person gave up. */
export const saidOf = (failure: ClientFailure): string | null =>
  failure._tag === 'SignInAgain' ? '' : null

const styles = StyleSheet.create({ window: { gap: space[4], minWidth: 280 } })
