// What a person does with an API key, on the page of the programs connected to Wica: a script or
// another application uses Wica as them with one. Wica shows a key once, when it is created, and
// keeps only what checks it.

import { AGENTS_RIGHT, type ApiKeyView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Choice, Failure, Heading, Ledger, P, Row, submitOnEnter } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { Panel, useChanges } from './frame.tsx'
import { Unasked } from './ToolApprovals.tsx'

type Reach = 'all' | 'agents'
const REACH: Record<Reach, string> = {
  all: 'Everything you can do',
  agents: 'Your Wicamarades only',
}
/** What the rights of a program or a key let it do, in words. */
export const reachOf = (rights: readonly string[]) =>
  REACH[rights.length === 1 && rights[0] === AGENTS_RIGHT ? 'agents' : 'all']

/** The window that creates a key, then shows it, once. */
export function NewKey(props: { readonly onCreated: () => Promise<void> }) {
  const client = useWicaClient()
  const changes = useChanges(props.onCreated)
  const [name, setName] = useState('')
  const [reach, setReach] = useState<Reach>('all')
  const [unasked, setUnasked] = useState<'allow' | 'pending' | null>(null)
  const [created, setCreated] = useState<string | null>(null)
  const create = async () => {
    if (changes.busy || !name.trim() || unasked === null) return
    const done = await changes.run(() =>
      client.createApiKey({
        name: name.trim(),
        unasked,
        ...(reach === 'agents' ? { rights: [AGENTS_RIGHT] } : {}),
      }),
    )
    if (done === null) return
    setName('')
    setUnasked(null)
    setCreated(done.token)
  }
  return (
    <>
      <Panel label="Create a key">
        <Heading level={3}>Create a key</Heading>
        <P>
          A key lets a script or another application use Wica as you. Anyone with the key can, so
          keep it secret.
        </P>
        <TextInput
          label="Name"
          hint="Tells this key apart, such as the script that uses it."
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          {...submitOnEnter(() => void create())}
        />
        <Choice
          label="What it can do"
          options={(['all', 'agents'] as const).map((value) => ({ value, label: REACH[value] }))}
          value={reach}
          onChange={setReach}
        />
        <Unasked value={unasked} onChange={setUnasked} />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={changes.busy}
            disabled={!name.trim() || unasked === null}
            onClick={() => void create()}
            label="Create a key"
          />
        </Row>
      </Panel>
      <Dialog
        open={created !== null}
        onClose={() => setCreated(null)}
        title="Your new key"
        closeLabel="Close"
      >
        <View style={styles.window}>
          <P>Copy this key now. Wica will not show it again.</P>
          <Ledger style={styles.token}>{created}</Ledger>
          <Row gap={space[2]}>
            <Button
              onClick={() => void navigator.clipboard?.writeText(created ?? '')}
              label="Copy"
            />
            <Button variant="primary" onClick={() => setCreated(null)} label="I copied it" />
          </Row>
        </View>
      </Dialog>
    </>
  )
}

/** The window that renames a key. */
export function RenameKey(props: {
  readonly apiKey: ApiKeyView
  readonly onClose: () => void
  readonly onDone: () => Promise<void>
}) {
  const client = useWicaClient()
  const [name, setName] = useState(props.apiKey.name)
  const changes = useChanges()
  const save = async () => {
    if (changes.busy || !name.trim()) return
    const done = await changes.run(() => client.renameApiKey(props.apiKey.id, name.trim()))
    if (done !== null) await props.onDone()
  }
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={`Rename “${props.apiKey.name}”`}
      closeLabel="Cancel"
    >
      <View style={styles.window}>
        <TextInput
          label="Name"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          {...submitOnEnter(() => void save())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={changes.busy}
            disabled={!name.trim()}
            onClick={() => void save()}
            label="Save"
          />
        </Row>
      </View>
    </Dialog>
  )
}

const styles = StyleSheet.create({
  window: { gap: space[4], minWidth: 280, maxWidth: 560 },
  token: { wordBreak: 'break-all' } as never,
})
