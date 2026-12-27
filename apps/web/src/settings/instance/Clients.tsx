// The services that sign people in only through a client registered with them (ADR 0064, 0080). An
// administrator registers this Wica with the vendor, and gives here what the vendor answered.

import type { InstanceSettingsView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { OutLink } from '../../Link.tsx'
import { useNotice } from '../../notices.tsx'
import { Failure, Help, Ledger, P, Row, RowItem, Rows, RowWords, Spacer } from '../../ui/kit.tsx'
import { space, text } from '../../ui/theme.ts'
import { WebText } from '../../ui/web.ts'
import { Confirm, useChanges, useConfirm } from '../frame.tsx'
import { REGISTRATION_PAGES } from '../key-pages.ts'
import { clean, type InstanceSection, saidBy, secretHint } from './frame.tsx'

type Client = InstanceSettingsView['clients'][number]

/** Names in a sentence: "Gmail, Drive and Calendar". */
const listed = (names: readonly string[]) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

export function RegisteredServices({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  const [changing, setChanging] = useState<Client | null>(null)
  const removal = useConfirm((it: Client) => client.removeConnectorClient(it.vendor), reload)
  return (
    <>
      <Rows>
        {settings.clients.map((it) => (
          <RowItem key={it.vendor} named={it.vendor}>
            <RowWords>
              <WebText style={text.cue}>{it.name}</WebText>
              <Help>
                {it.clientId === null
                  ? `Register this Wica there to offer ${listed(it.opens)}.`
                  : it.secret
                    ? `Offers ${listed(it.opens)}.`
                    : `Wica can no longer read the client secret. Give it again to offer ${listed(it.opens)}.`}
              </Help>
            </RowWords>
            <Spacer />
            <Row gap={space[1]}>
              <Button
                variant="quiet"
                aria-label={`${it.clientId === null ? 'Set up' : 'Change'} ${it.name}`}
                onClick={() => setChanging(it)}
                label={it.clientId === null ? 'Set up' : 'Change'}
              />
              {it.clientId === null ? null : (
                <Button
                  variant="quiet"
                  aria-label={`Remove ${it.name}`}
                  onClick={() => removal.ask(it)}
                  label="Remove"
                />
              )}
            </Row>
          </RowItem>
        ))}
      </Rows>
      <Confirm
        {...removal.props}
        title="Remove the registration"
        action="Remove"
        question={`Remove the registration with ${removal.asked?.name ?? ''}? The accounts people connected through it stop working until it is back.`}
      />
      {changing === null ? null : (
        <ClientWindow
          client={changing}
          returnAddress={settings.clientReturnAddress}
          onClose={() => setChanging(null)}
          onSaved={async () => {
            await reload()
            setChanging(null)
          }}
        />
      )}
    </>
  )
}

function ClientWindow(props: {
  readonly client: Client
  readonly returnAddress: string
  readonly onClose: () => void
  readonly onSaved: () => Promise<void>
}) {
  const wica = useWicaClient()
  const notice = useNotice()
  const { client } = props
  const changes = useChanges(props.onSaved)
  const [clientId, setClientId] = useState(client.clientId ?? '')
  const [clientSecret, setClientSecret] = useState('')
  const same = client.clientId !== null && client.clientId === clean(clientId)
  const kept = same && client.secret
  const page = REGISTRATION_PAGES[client.vendor]
  const save = async () => {
    if (changes.busy) return
    if (clean(clientId) === '') return changes.setFailure('Give the client ID.')
    if (clean(clientSecret) === '' && !kept) return changes.setFailure('Give the client secret.')
    const saved = await changes.run(
      () =>
        wica.setConnectorClient(client.vendor, {
          clientId: clean(clientId),
          ...(clean(clientSecret) === '' ? {} : { clientSecret: clean(clientSecret) }),
        }),
      saidBy,
    )
    if (saved !== null) notice({ text: `People can now connect ${listed(client.opens)}.` })
  }
  return (
    <Dialog open onClose={props.onClose} title={`Register with ${client.name}`} closeLabel="Close">
      <View style={styles.window}>
        <P>
          On {client.name}’s site, create an OAuth application for this Wica. Where it asks for the
          address people come back to, give this one:
        </P>
        <Ledger>{props.returnAddress}</Ledger>
        <Row gap={space[2]}>
          <Button
            variant="quiet"
            onClick={() => {
              void navigator.clipboard?.writeText(props.returnAddress)
              notice({ text: 'The address is copied.' })
            }}
            label="Copy the address"
          />
          {page === undefined ? null : (
            <OutLink href={page} newTab alone>
              {`Open ${client.name}’s site`}
            </OutLink>
          )}
        </Row>
        <TextInput
          label="Client ID"
          hint={`${client.name} gives it with the secret.`}
          autoComplete="off"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        />
        <SecretField
          label="Client secret"
          hint={secretHint(kept, same && !client.secret)}
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button variant="primary" busy={changes.busy} onClick={() => void save()} label="Save" />
        </Row>
      </View>
    </Dialog>
  )
}

const styles = StyleSheet.create({ window: { gap: space[4], minWidth: 260, maxWidth: 560 } })
