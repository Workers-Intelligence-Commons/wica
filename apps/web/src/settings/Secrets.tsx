// Secrets (ADR 0013): a person's own, or those of an organization or of the instance, which their
// admins write. Written here, used by the hub at the moment of a call, and never shown again, not
// even to the person who wrote them.

import type { ClientResult, SecretOwner } from '@workers-intelligence-commons/wica-hub-client'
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

/** The secrets of `owner`, by default the person's own. */
export function Secrets(props: { readonly owner?: SecretOwner }) {
  const client = useHubClient()
  const { owner } = props
  // Read when the section appears: a section shows one owner for its whole life.
  const [loaded, reload] = useLoad(() => client.secrets(owner))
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
    void act(() => client.writeSecret(name.trim(), value, owner)).then((ok) => {
      if (!ok) return
      setName('')
      setValue('')
    })
  }

  return (
    <Stack>
      <P>
        {owner === undefined || owner.kind === 'person'
          ? "Keys and tokens your agents use, such as a model provider's API key."
          : owner.kind === 'organization'
            ? "Keys the agents that spend for this organization use, such as a model provider's API key under model:anthropic."
            : 'Keys of the hub itself, which its admins write.'}{' '}
        The hub encrypts each one and never shows it again: to change one, write it again under the
        same name.
      </P>
      <Shown loaded={loaded} label="Loading the secrets">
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
                    onClick={() => void act(() => client.removeSecret(secret.name, owner))}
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
