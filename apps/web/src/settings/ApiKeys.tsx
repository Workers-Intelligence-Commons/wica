// What a person does with an API key, on the page of the programs connected to Wica: a script or
// another application uses Wica as them with one. Wica shows a key once, when it is created, and
// keeps only what checks it.

import { AGENTS_RIGHT, type ApiKeyView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { say, useWords } from '../language/i18n.ts'
import { Choice, Failure, Heading, Ledger, P, Row, submitOnEnter } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { Panel, useChanges } from './frame.tsx'
import { Unasked } from './Permissions.tsx'

type Reach = 'all' | 'agents'
const REACH: Record<Reach, string> = {
  get all() {
    return say('settings:reachAll')
  },
  get agents() {
    return say('settings:reachMates')
  },
}
/** What the rights of a program or a key let it do, in words. */
export const reachOf = (rights: readonly string[]) =>
  REACH[rights.length === 1 && rights[0] === AGENTS_RIGHT ? 'agents' : 'all']

/** The window that creates a key, then shows it, once. */
export function NewKey(props: { readonly onCreated: () => Promise<void> }) {
  const t = useWords()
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
      <Panel label={t('settings:createKey')}>
        <Heading level={3}>{t('settings:createKey')}</Heading>
        <P>{t('settings:createKeyWhy')}</P>
        <TextInput
          label={t('settings:name')}
          hint={t('settings:keyNameHint')}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          {...submitOnEnter(() => void create())}
        />
        <Choice
          label={t('settings:keyReach')}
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
            label={t('settings:createKey')}
          />
        </Row>
      </Panel>
      <Dialog
        open={created !== null}
        onClose={() => setCreated(null)}
        title={t('settings:newKey')}
        closeLabel={t('common:close')}
      >
        <View style={styles.window}>
          <P>{t('settings:copyKeyNow')}</P>
          <Ledger style={styles.token}>{created}</Ledger>
          <Row gap={space[2]}>
            <Button
              onClick={() => void navigator.clipboard?.writeText(created ?? '')}
              label={t('settings:copy')}
            />
            <Button
              variant="primary"
              onClick={() => setCreated(null)}
              label={t('settings:copiedIt')}
            />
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
  const t = useWords()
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
      title={t('settings:renameNamed', { name: props.apiKey.name })}
      closeLabel={t('common:cancel')}
    >
      <View style={styles.window}>
        <TextInput
          label={t('settings:name')}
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
            label={t('settings:save')}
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
