// The person's secrets (ADR 0013): written here, used by the hub at the moment of a call, and never
// shown again, not even to the person who wrote them.

import type { ClientResult } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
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
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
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
  const ready = !busy && name.trim() !== '' && value.trim() !== ''
  const save = () => {
    if (!ready) return
    void act(() => client.writeSecret(name.trim(), value)).then((ok) => {
      if (!ok) return
      setName('')
      setValue('')
    })
  }

  return (
    <Stack>
      <P>
        Keys and tokens your agents use, such as a model provider's API key. The hub encrypts each
        one and never shows it again: to change one, write it again under the same name.
      </P>
      <Shown loaded={loaded} label="Loading your secrets">
        {({ secrets }) =>
          secrets.length === 0 ? (
            <Empty>No secret yet.</Empty>
          ) : (
            <Rows>
              {secrets.map((secret) => (
                <RowItem key={secret.name}>
                  <Ledger>{secret.name}</Ledger>
                  <Aside>written {new Date(secret.updatedAt).toLocaleString()}</Aside>
                  <Spacer />
                  <Button
                    variant="quiet"
                    disabled={busy}
                    onClick={() => void act(() => client.removeSecret(secret.name))}
                  >
                    Remove
                  </Button>
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Shown>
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
        {...submitOnEnter(save)}
      />
      <Failure>{failure}</Failure>
      <Row>
        <Button variant="primary" disabled={!ready} onClick={save}>
          Save the secret
        </Button>
      </Row>
    </Stack>
  )
}
