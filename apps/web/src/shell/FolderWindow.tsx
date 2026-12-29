// The window of a folder of the person's list (ADR 0057), new or not: its name, and every room of the
// list to tick, so that a folder is made, filled, renamed and emptied in one place. A folder exists
// while a room is in it: taking the last one out removes it, and changes nothing in the rooms.

import {
  useAgents,
  useChannels,
  useConversations,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { MemberBoxes } from '../screens/ChannelRoom.tsx'
import { Failure, P, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
import { inOrganization } from './organization.tsx'

export function FolderWindow(props: {
  /** The folder by its name; `null` for a new one. */
  readonly folder: string | null
  readonly organizationId: string | null
  readonly onClose: () => void
}) {
  const t = useWords()
  const { folder } = props
  const client = useWicaClient()
  const { agents } = useAgents()
  const { channels } = useChannels()
  const { conversations } = useConversations()
  const within = (room: { readonly folder?: string | null }) =>
    folder !== null && room.folder === folder
  const rooms = [
    ...agents.map((row) => ({ ...row, listed: true })),
    ...channels.map((row) => ({ ...row, name: row.title || t('common:untitled'), listed: true })),
    ...conversations.map((row) => ({
      ...row,
      name: row.title || t('common:untitled'),
      listed: false,
    })),
  ].filter(
    (room) =>
      inOrganization(room, props.organizationId) &&
      (within(room) || (room.listed && room.hidden !== true)),
  )
  const [name, setName] = useState(folder ?? '')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(rooms.filter(within).map(({ id }) => id)),
  )
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const ready = name.trim() !== '' && chosen.size > 0
  const put = async (to: string, inside: ReadonlySet<string>) => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    const moves = rooms.flatMap((room) => {
      const wanted = inside.has(room.id) ? to : within(room) ? '' : null
      return wanted === null || wanted === (room.folder ?? '') ? [] : [{ id: room.id, wanted }]
    })
    const done = await Promise.all(
      moves.map(({ id, wanted }) => client.arrange(id, { folder: wanted })),
    )
    setBusy(false)
    const failed = done.find((one) => !one.ok)
    if (failed && !failed.ok) return setFailure(describe(failed.failure))
    props.onClose()
  }
  const save = () => (ready ? put(name.trim(), chosen) : undefined)
  return (
    <Dialog title={folder ?? t('shell:newFolder')} open onClose={props.onClose}>
      <Stack>
        <P>{folder === null ? t('shell:folderNew') : t('shell:folderKept')}</P>
        <TextInput
          label={t('common:name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          required
          {...submitOnEnter(() => void save())}
        />
        <MemberBoxes
          agents={rooms.map((room) => ({
            id: room.id,
            name:
              room.folder && !within(room)
                ? t('shell:nowIn', { name: room.name, folder: room.folder })
                : room.name,
          }))}
          chosen={chosen}
          onChange={setChosen}
        />
        <Failure>{failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={busy}
            disabled={!ready}
            onClick={() => void save()}
            label={folder === null ? t('shell:makeFolder') : t('common:save')}
          />
          {folder === null ? null : (
            <Button
              variant="quiet"
              busy={busy}
              onClick={() => void put('', new Set())}
              label={t('shell:removeFolder')}
            />
          )}
        </Row>
      </Stack>
    </Dialog>
  )
}
