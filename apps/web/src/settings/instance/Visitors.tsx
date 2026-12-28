// How this Wica tells visitors apart (ADR 0081): what it sees of who reads this page, and, behind a
// proxy it does not know by itself, the header in which that proxy says who each visitor is.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Sheet, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Failure, Heading, Help, Ledger, P, Row, Stack } from '../../ui/kit.tsx'
import { useFocusBack } from '../../ui/focus.ts'
import { space } from '../../ui/theme.ts'
import { WebView } from '../../ui/web.ts'
import { Confirm, useChanges, useConfirm } from '../frame.tsx'
import { type InstanceSection, numberOf, saidBy, Saved, SettingForm } from './frame.tsx'

/** Whether Wica sees nothing of who reads this page, which its administrator has to know. */
export const seesNobody = ({ visitors }: InstanceSection['settings']) =>
  visitors !== null && visitors.address === null

export function Visitors({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  const { visitors } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const removal = useConfirm<true>(() => client.removeProxy(), reload)
  if (visitors === null) return null
  const { proxy, address, through } = visitors
  const set = () => setChanging(true)
  return (
    <>
      <Heading level={3}>How Wica tells visitors apart</Heading>
      {address === null ? (
        <View role="alert">
          <Sheet tone="red" title="Unknown visitors">
            <View style={styles.sheet}>
              <P>
                {proxy !== null
                  ? 'The proxy you set no longer says who opened this page. Everyone who comes this way looks the same to Wica.'
                  : through === null
                    ? 'Wica does not see where you come from. Everyone who comes this way looks the same to it.'
                    : `You come to this Wica from ${through}, an address inside a private network. If other people come from the internet, they all have this same address for Wica.`}
              </P>
              <P>
                One stranger who tries many passwords can then keep everyone from using theirs on a
                new device. Links, passkeys and devices already known go on working.
              </P>
              <P>
                If only people of your own network open this Wica, there is nothing to do. If it is
                behind a proxy, such as nginx or Traefik, tell Wica which one. If it runs on Docker
                in rootless mode, Docker hides the addresses, and its page about rootless mode says
                how to keep them.
              </P>
              {changing ? null : (
                <Row>
                  <Button
                    ref={button}
                    onClick={set}
                    label={proxy === null ? 'Set the proxy' : 'Change the proxy'}
                  />
                </Row>
              )}
            </View>
          </Sheet>
        </View>
      ) : (
        <P>
          Wica sees you at <Ledger>{address}</Ledger>, and counts the passwords tried from each
          address apart. If this is not your address on the internet, a proxy stands in front of
          this Wica, and you can say here how it names its visitors.
        </P>
      )}
      {changing ? (
        <ProxyForm
          visitors={visitors}
          onDone={async () => {
            await reload()
            setChanging(false)
          }}
          onCancel={() => setChanging(false)}
        />
      ) : proxy !== null ? (
        <Saved
          title={`The proxy writes them in ${proxy.header}`}
          about={`${proxy.count === 1 ? 'One proxy writes' : `${proxy.count} proxies write`} in it${proxy.from.length === 0 ? '' : `, from ${proxy.from.join(', ')}`}.`}
        >
          {address === null ? null : (
            <Button ref={button} variant="quiet" onClick={set} label="Change" />
          )}
          <Button variant="quiet" onClick={() => removal.ask(true)} label="Remove" />
        </Saved>
      ) : address === null ? null : (
        <Row>
          <Button ref={button} variant="quiet" onClick={set} label="Set a proxy" />
        </Row>
      )}
      <Confirm
        {...removal.props}
        title="Remove the proxy"
        action="Remove"
        question="Stop reading who visitors are from the proxy? Wica then sees the address of the proxy for everyone who comes through it."
      />
    </>
  )
}

function ProxyForm(props: {
  readonly visitors: NonNullable<InstanceSection['settings']['visitors']>
  readonly onDone: () => Promise<void>
  readonly onCancel: () => void
}) {
  const client = useWicaClient()
  const { proxy, address, through } = props.visitors
  const changes = useChanges()
  const [header, setHeader] = useState(proxy?.header ?? 'X-Forwarded-For')
  const [count, setCount] = useState(String(proxy?.count ?? 1))
  const [from, setFrom] = useState(proxy?.from.join(', ') ?? '')
  const [seen, setSeen] = useState<string | null>(null)
  const body = () => ({ header, count: numberOf(count) ?? 0, from })
  /** What was tried is said only while the fields still hold it. */
  const typed = (change: (value: string) => void) => (e: { target: { value: string } }) => {
    setSeen(null)
    change(e.target.value)
  }
  const look = async () => {
    if (changes.busy) return
    setSeen(null)
    const found = await changes.run(() => client.tryProxy(body()), saidBy)
    if (found !== null) setSeen(found.address)
  }
  return (
    <SettingForm
      label="The proxy in front of this Wica"
      typed={JSON.stringify([header, count, from])}
      saved="Wica reads who visitors are from the proxy."
      wrong={() => (header.trim() === '' ? 'Give the name of the header.' : null)}
      save={() => client.setProxy(body())}
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <TextInput
        label="Header with the address of the visitor"
        hint="Most proxies write X-Forwarded-For. Cloudflare in front of your server writes CF-Connecting-IP."
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={header}
        onChange={typed(setHeader)}
      />
      <TextInput
        label="Proxies one behind the other"
        hint="Without counting the one that comes with Wica. With too small a number, everyone has the address of a proxy. With too large a one, a visitor can choose the address Wica sees."
        type="number"
        min={1}
        max={10}
        value={count}
        onChange={typed(setCount)}
      />
      <TextInput
        label="Addresses of the proxy"
        hint={
          through === null && address !== null
            ? `Needed when the proxy is on the internet. This page came to Wica from ${address}. Ranges such as 203.0.113.0/24 work too.`
            : 'Only for a proxy on the internet. Leave it empty for one on the network of this Wica.'
        }
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={from}
        onChange={typed(setFrom)}
      />
      <Stack gap={space[2]}>
        <Row>
          <Button variant="quiet" busy={changes.busy} onClick={() => void look()} label="Try it" />
        </Row>
        <WebView role="status">
          {seen === null ? null : (
            <P>
              With this, Wica sees you at <Ledger>{seen}</Ledger>. Save it if this is your own
              address. If it is the one of a proxy, raise the number.
            </P>
          )}
        </WebView>
        <Failure>{changes.failure}</Failure>
      </Stack>
      <Help>
        Set this only if everyone comes through the proxy. Someone who reaches this Wica without it
        could write any address in that header.
      </Help>
    </SettingForm>
  )
}

const styles = StyleSheet.create({ sheet: { gap: space[3] } })
