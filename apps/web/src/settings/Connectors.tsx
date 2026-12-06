// The person's Connectors (ADR 0017): remote MCP servers whose tools their agents use. A Connector
// signs in with OAuth, where the server's own page asks the person, or with a key the person
// pastes; the hub keeps either and never shows it again (ADR 0013).

import type { ClientResult, ConnectorView } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Badge, Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Shown, useLoad } from './load.tsx'

/** What the hub said when the person came back from a sign-in, read from the page's address. */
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
      : 'of this hub'

export function Connectors() {
  const client = useHubClient()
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

  const signIn = async (connectorId: string) => {
    const started = await act(() => client.signInConnector(connectorId))
    if (started.ok) location.assign(started.value.url)
  }

  return (
    <div className="settings-section">
      <p>
        Remote MCP servers your agents use, such as Notion. Add the server's address, then sign in
        if it asks: the hub keeps the access and never shows it again. Tools appear to your agents
        as <code>name__tool</code>.
      </p>
      {outcome ? <p role="status">{outcome}</p> : null}
      <Shown loaded={loaded} label="Loading your Connectors">
        {({ connectors }) =>
          connectors.length === 0 ? (
            <p className="empty">No Connector yet.</p>
          ) : (
            <ul className="rows">
              {connectors.map((connector) => (
                <li key={connector.id}>
                  <strong>{connector.name}</strong>
                  <Badge status={connector.status === 'ready' ? 'admitted' : 'pending'}>
                    {connector.status === 'ready' ? 'ready' : 'sign in needed'}
                  </Badge>
                  <span className="aside">
                    {connector.url}, {ownerText(connector)}
                  </span>
                  {connector.manage ? (
                    <>
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() => void signIn(connector.id)}
                      >
                        Sign in
                      </Button>
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() => setKeyFor(keyFor === connector.id ? null : connector.id)}
                      >
                        Use a key
                      </Button>
                      {connector.auth === 'none' ? null : (
                        <Button
                          variant="quiet"
                          disabled={busy}
                          onClick={() => void act(() => client.signOutConnector(connector.id))}
                        >
                          Sign out
                        </Button>
                      )}
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() => void act(() => client.removeConnector(connector.id))}
                      >
                        Remove
                      </Button>
                    </>
                  ) : null}
                  {keyFor === connector.id ? (
                    <form
                      className="form"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void act(() => client.setConnectorKey(connector.id, { value: key })).then(
                          (done) => {
                            if (!done.ok) return
                            setKey('')
                            setKeyFor(null)
                          },
                        )
                      }}
                    >
                      <SecretField
                        label="Key"
                        hint="Sent to this server only, as a bearer token."
                        value={key}
                        onChange={(e) => setKey(e.target.value)}
                        required
                      />
                      <Button type="submit" variant="primary" disabled={busy || !key.trim()}>
                        Save the key
                      </Button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        }
      </Shown>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void act(() => client.addConnector({ name: name.trim(), url: url.trim() })).then(
            (done) => {
              if (!done.ok) return
              setName('')
              setUrl('')
            },
          )
        }}
      >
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
        />
        <p className="failure" role="alert">
          {failure}
        </p>
        <Button type="submit" variant="primary" disabled={busy || !name.trim() || !url.trim()}>
          Add the Connector
        </Button>
      </form>
    </div>
  )
}
