// The person's Connectors (ADR 0017): remote MCP servers whose tools their agents use. A Connector
// signs in with OAuth, where the server's own page asks the person, or with a key the person
// pastes; Wica keeps either and never shows it again (ADR 0013).

import type { ClientResult, ConnectorView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Badge, Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe } from '../failures.ts'
import {
  Aside,
  Empty,
  Failure,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { Shown, useLoad } from './load.tsx'

/** What Wica said when the person came back from a sign-in, read from the page's address. */
function signInOutcome(search: string): string | null {
  const query = new URLSearchParams(search)
  if (query.has('connected')) return 'The Connector is signed in.'
  const error = query.get('error')
  if (error === null) return null
  return error === 'UnknownSignIn'
    ? 'This sign-in expired or was already used. Sign in again.'
    : `The sign-in failed (${error}). Try again.`
}

const ownerText = (connector: ConnectorView) =>
  connector.owner.kind === 'person'
    ? 'yours'
    : connector.owner.kind === 'organization'
      ? `of ${connector.owner.id}`
      : 'of this server'

/** A Connector's name: lowercase letters, digits and dashes, as Wica takes it. */
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

export function Connectors() {
  const client = useWicaClient()
  const [loaded, reload] = useLoad(client.connectors)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [keyFor, setKeyFor] = useState<string | null>(null)
  const [key, setKey] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const outcome = signInOutcome(typeof location === 'undefined' ? '' : location.search)

  const act = async <A,>(work: () => ClientResult<A>) => {
    setBusy(true)
    setFailure(null)
    const done = await work()
    setBusy(false)
    if (!done.ok) setFailure(describe(done.failure))
    await reload()
    return done
  }

  const signIn = async (connectorId: string, accountId: string) => {
    const started = await act(() => client.signInConnector(connectorId, accountId))
    if (started.ok) location.assign(started.value.url)
  }
  const saveKey = (connectorId: string, accountId: string) => {
    if (busy || !key.trim()) return
    void act(() => client.setConnectorKey(connectorId, accountId, { value: key })).then((done) => {
      if (!done.ok) return
      setKey('')
      setKeyFor(null)
    })
  }
  const ready = !busy && NAME.test(name.trim()) && url.trim() !== ''
  const add = () => {
    if (!ready) return
    void act(() => client.addConnector({ name: name.trim(), url: url.trim() })).then((done) => {
      if (!done.ok) return
      setName('')
      setUrl('')
    })
  }

  return (
    <Stack>
      <P>
        Remote MCP servers your agents use, such as Notion. Add the server's address, then sign in
        if it asks: Wica keeps the access and never shows it again. Tools appear to your agents as{' '}
        <Ledger>name__tool</Ledger>, named after each account.
      </P>
      {outcome ? (
        <WebView role="status">
          <P>{outcome}</P>
        </WebView>
      ) : null}
      <Shown loaded={loaded} label="Loading your Connectors">
        {({ connectors }) =>
          connectors.length === 0 ? (
            <Empty>No Connector yet.</Empty>
          ) : (
            <Rows>
              {connectors.map((connector) => (
                <RowItem key={connector.id}>
                  <WebText style={text.cue}>{connector.name}</WebText>
                  <Aside>
                    {connector.url}, {ownerText(connector)}
                  </Aside>
                  {connector.manage ? (
                    <Row gap={space[1]}>
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() => void act(() => client.removeConnector(connector.id))}
                      >
                        Remove
                      </Button>
                    </Row>
                  ) : null}
                  {connector.accounts.map((account) => (
                    <View key={account.id} style={styles.account}>
                      <Row gap={space[1]}>
                        <Ledger>{account.label}__tool</Ledger>
                        <Badge status={account.status === 'ready' ? 'admitted' : 'pending'}>
                          {account.status === 'ready' ? 'ready' : 'sign in needed'}
                        </Badge>
                      </Row>
                      {connector.manage ? (
                        <Row gap={space[1]}>
                          <Button
                            variant="quiet"
                            disabled={busy}
                            onClick={() => void signIn(connector.id, account.id)}
                          >
                            Sign in
                          </Button>
                          <Button
                            variant="quiet"
                            disabled={busy}
                            onClick={() => setKeyFor(keyFor === account.id ? null : account.id)}
                          >
                            Use a key
                          </Button>
                          {account.auth === 'none' ? null : (
                            <Button
                              variant="quiet"
                              disabled={busy}
                              onClick={() =>
                                void act(() => client.signOutConnector(connector.id, account.id))
                              }
                            >
                              Sign out
                            </Button>
                          )}
                        </Row>
                      ) : null}
                      {keyFor === account.id ? (
                        <View style={styles.keyForm}>
                          <SecretField
                            label="Key"
                            hint="Sent to this server only, as a bearer token."
                            value={key}
                            onChange={(e) => setKey(e.target.value)}
                            required
                            {...submitOnEnter(() => saveKey(connector.id, account.id))}
                          />
                          <Row>
                            <Button
                              variant="primary"
                              disabled={busy || !key.trim()}
                              onClick={() => saveKey(connector.id, account.id)}
                            >
                              Save the key
                            </Button>
                          </Row>
                        </View>
                      ) : null}
                    </View>
                  ))}
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Shown>
      <TextInput
        label="Name"
        hint="Lowercase letters, digits and dashes, such as notion. It prefixes the tools."
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={32}
        pattern="[a-z0-9][a-z0-9\-]{0,31}"
        required
      />
      <TextInput
        label="Address"
        hint="The server's MCP address, starting with https://."
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        required
        {...submitOnEnter(add)}
      />
      <Failure>{failure}</Failure>
      <Row>
        <Button variant="primary" disabled={!ready} onClick={add}>
          Add the Connector
        </Button>
      </Row>
    </Stack>
  )
}

const styles = StyleSheet.create({
  keyForm: { flexBasis: '100%', gap: space[3] },
  account: { flexBasis: '100%', gap: space[1] },
})
