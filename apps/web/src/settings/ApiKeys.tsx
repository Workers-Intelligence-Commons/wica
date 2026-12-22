// The person's API keys: a script or another application uses Wica as them with one. Wica shows a
// key once, when it is created, and keeps only what checks it.

import { AGENTS_RIGHT, type ApiKeyView } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, Description, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'
import { Unasked } from './ToolApprovals.tsx'
import { dateText, momentText } from './tree.ts'

type Reach = 'all' | 'agents'
const REACH: Record<Reach, string> = {
  all: 'Everything you can do',
  agents: 'Your Wicamarades only',
}
const reachOf = (key: ApiKeyView): Reach =>
  key.rights.length === 1 && key.rights[0] === AGENTS_RIGHT ? 'agents' : 'all'

export function ApiKeys() {
  const client = useWicaClient()
  const keys = useResource((c) => c.apiKeys())
  const revoke = useConfirm((key: ApiKeyView) => client.revokeApiKey(key.id), keys.reload)
  const changes = useChanges(keys.reload)
  const [name, setName] = useState('')
  const [reach, setReach] = useState<Reach>('all')
  const [unasked, setUnasked] = useState<'allow' | 'pending' | null>(null)
  const [created, setCreated] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<ApiKeyView | null>(null)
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
    <Stack>
      <Description>
        A key lets a script or another application use Wica as you. Anyone with the key can, so keep
        it secret.
      </Description>
      <Loaded resource={keys} label="Loading your API keys">
        {({ keys: list }) =>
          list.length === 0 ? (
            <Empty>No key yet.</Empty>
          ) : (
            <Rows>
              {list.map((key) => (
                <RowItem key={key.id}>
                  <View style={styles.key}>
                    <WebText style={text.cue}>{key.name}</WebText>
                    <Aside>{REACH[reachOf(key)]}</Aside>
                    <Aside>Created on {dateText(key.createdAt)}</Aside>
                    {key.expiresAt === null ? null : (
                      <Aside>Works until {momentText(key.expiresAt)}</Aside>
                    )}
                  </View>
                  <Spacer />
                  <Row gap={space[1]}>
                    <Button variant="quiet" onClick={() => setRenaming(key)} label="Rename" />
                    <Button variant="quiet" onClick={() => revoke.ask(key)} label="Revoke" />
                  </Row>
                </RowItem>
              ))}
            </Rows>
          )
        }
      </Loaded>
      <Panel label="Create a key">
        <Heading level={3}>Create a key</Heading>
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
      <Confirm
        {...revoke.props}
        title="Revoke a key"
        action="Revoke"
        question={`Revoke “${revoke.asked?.name ?? ''}”? Scripts that use it stop working at once.`}
      />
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
      {renaming ? (
        <Rename
          apiKey={renaming}
          onClose={() => setRenaming(null)}
          onDone={async () => {
            setRenaming(null)
            await keys.reload()
          }}
        />
      ) : null}
    </Stack>
  )
}

function Rename(props: {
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
  key: { flexShrink: 1, gap: space[1] },
  window: { gap: space[4], minWidth: 280, maxWidth: 560 },
  token: { wordBreak: 'break-all' } as never,
})
