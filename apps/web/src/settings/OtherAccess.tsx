// What else has access to the account of the person (ADR 0081): after they changed or removed their
// password, and whenever they ask. One press ends all of it but the browser they are in.

import type { OtherAccessView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog } from '@workers-intelligence-commons/components'
import { StyleSheet, View } from 'react-native'
import { useNotice } from '../notices.tsx'
import { endpointHere } from '../notifications/device.ts'
import { Aside, Failure, Help, P, Row, RowItem, Rows, RowWords } from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Loaded, useChanges } from './frame.tsx'
import { dateText, momentText } from './tree.ts'

/** One line for each thing that has access, with what it is. */
const lines = (others: OtherAccessView): readonly (readonly [name: string, what: string])[] => [
  ...others.browsers.map(
    (it) => ['Another browser', `Signed in on ${momentText(it.signedInAt)}`] as const,
  ),
  ...others.passkeys.map(
    (it) =>
      [
        it.name,
        `Passkey saved on ${dateText(it.createdAt)}${others.passkeysStay ? ', which stays' : ''}`,
      ] as const,
  ),
  ...others.programs.map(
    (it) =>
      [
        it.name,
        it.way === 'key' ? 'Program with one of your API keys' : 'Program you signed in',
      ] as const,
  ),
  ...others.notified.map((name) => [name, 'Receives your notifications'] as const),
]

export function OtherAccess(props: {
  /** Whether the password has just changed, or went. */
  readonly changed: boolean
  readonly onClose: () => void
  readonly onDone: () => Promise<void>
}) {
  const client = useWicaClient()
  const notice = useNotice()
  const others = useResource(async (c) => {
    const found = await c.otherAccess()
    if (!found.ok) return found
    // The browser the person is in is not something else.
    const here = await endpointHere()
    const settings = here === null ? null : await c.notificationSettings()
    const mine = settings?.ok
      ? settings.value.targets.find((it) => 'endpoint' in it && it.endpoint === here)
      : undefined
    const name = mine !== undefined && 'endpoint' in mine ? mine.name : null
    const at = name === null ? -1 : found.value.notified.indexOf(name)
    return {
      ok: true as const,
      value: { ...found.value, notified: found.value.notified.filter((_, i) => i !== at) },
    }
  })
  const changes = useChanges(props.onDone)
  const end = async () => {
    if (changes.busy) return
    const here = await endpointHere()
    if ((await changes.run(() => client.disconnectOthers(here))) === null) return
    notice({ text: 'Everything else is disconnected.' })
    props.onClose()
  }
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={props.changed ? 'What still has access' : 'What has access to your account'}
      closeLabel="Close"
    >
      <View style={styles.window}>
        <Loaded resource={others} label="Loading what has access to your account">
          {(value) => {
            const all = lines(value)
            const goes = all.length - (value.passkeysStay ? value.passkeys.length : 0)
            return all.length === 0 ? (
              <>
                <P>Nothing else has access to your account: only this browser.</P>
                <Row>
                  <Button variant="primary" onClick={props.onClose} label="Close" />
                </Row>
              </>
            ) : (
              <>
                <P>
                  {props.changed
                    ? 'A change of password stops none of these: they still reach your account. If you know them all, keep them.'
                    : 'Besides this browser, these reach your account.'}
                </P>
                <Rows>
                  {all.map(([name, what], i) => (
                    <RowItem key={`${i} ${name}`}>
                      <RowWords>
                        <WebText style={text.cue}>{name}</WebText>
                        <Aside>{what}</Aside>
                      </RowWords>
                    </RowItem>
                  ))}
                </Rows>
                {value.passkeysStay ? (
                  <Help>
                    Your passkeys stay, because nothing else lets you in. Remove the ones you do not
                    know in the list of your passkeys.
                  </Help>
                ) : null}
                <Failure>{changes.failure}</Failure>
                <Row>
                  {goes === 0 ? null : (
                    <Button
                      variant="primary"
                      busy={changes.busy}
                      onClick={() => void end()}
                      label="Disconnect everything else"
                    />
                  )}
                  <Button variant="quiet" onClick={props.onClose} label="Keep them" />
                </Row>
              </>
            )
          }}
        </Loaded>
      </View>
    </Dialog>
  )
}

const styles = StyleSheet.create({ window: { gap: space[4], minWidth: 280, maxWidth: 560 } })
