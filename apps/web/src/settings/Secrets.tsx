// The person's secrets (ADR 0013): written here, used by the hub at the moment of a call, and never
// shown again, not even to the person who wrote them.

import type { ClientResult } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Shown, useLoad } from './load.tsx'

export function Secrets() {
  const client = useHubClient()
  const [loaded, reload] = useLoad(client.secrets)
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const act = async (work: () => ClientResult<unknown>) => {
    setBusy(true)
    setFailure(null)
    const done = await work()
    setBusy(false)
    if (!done.ok) setFailure(describe(done.failure))
    await reload()
    return done.ok
  }

  return (
    <div className="settings-section">
      <p>
        Keys and tokens your agents use, such as a model provider's API key. The hub encrypts each
        one and never shows it again: to change one, write it again under the same name.
      </p>
      <Shown loaded={loaded} label="Loading your secrets">
        {({ secrets }) =>
          secrets.length === 0 ? (
            <p className="empty">No secret yet.</p>
          ) : (
            <ul className="rows">
              {secrets.map((secret) => (
                <li key={secret.name}>
                  <code>{secret.name}</code>
                  <span className="aside">
                    written {new Date(secret.updatedAt).toLocaleString()}
                  </span>
                  <Button
                    variant="quiet"
                    disabled={busy}
                    onClick={() => void act(() => client.removeSecret(secret.name))}
                  >
                    Remove
                  </Button>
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
          void act(() => client.writeSecret(name.trim(), value)).then((ok) => {
            if (!ok) return
            setName('')
            setValue('')
          })
        }}
      >
        <TextInput
          label="Name"
          hint="Such as model:anthropic."
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={100}
          required
        />
        <SecretField
          label="Value"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required
        />
        <p className="failure" role="alert">
          {failure}
        </p>
        <Button type="submit" variant="primary" disabled={busy || !name.trim() || !value.trim()}>
          Save the secret
        </Button>
      </form>
    </div>
  )
}
