// The rows of a room's menu that arrange the person's list (ADR 0057): keep the room among the
// favorites at the top, put it in a folder, or hide it. None of them changes what the room does,
// except that a hidden room sends no notification.

import type { Arranged } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { MenuRow } from '../ui/Menu.tsx'
import { Rename } from '../ui/Rename.tsx'

export function ArrangeRows(props: {
  readonly id: string
  /** How the person's list holds the room now. */
  readonly arranged: Arranged
  readonly close: () => void
}) {
  const client = useWicaClient()
  const notice = useNotice()
  const { favorite, folder, hidden } = props.arranged
  const arrange = async (body: Parameters<typeof client.arrange>[1]) => {
    const done = await client.arrange(props.id, body)
    if (!done.ok) notice({ text: describe(done.failure), warn: true })
    return done.ok ? null : describe(done.failure)
  }
  return (
    <>
      <MenuRow
        icon="sparkle"
        label={favorite === true ? 'Take it out of your favorites' : 'Keep it in your favorites'}
        onPress={() => {
          void arrange({ favorite: favorite !== true })
          props.close()
        }}
      />
      <Rename
        row
        label="Folder"
        icon={folder ? `Move it from ${folder}` : 'Put it in a folder'}
        value={folder ?? ''}
        save={(value) => arrange({ folder: value })}
      />
      {folder ? (
        <MenuRow
          icon="list"
          label={`Take it out of ${folder}`}
          onPress={() => {
            void arrange({ folder: '' })
            props.close()
          }}
        />
      ) : null}
      <MenuRow
        icon={hidden === true ? 'eye' : 'eye-slash'}
        label={hidden === true ? 'Show it in your list' : 'Hide it from your list'}
        onPress={() => {
          void arrange({ hidden: hidden !== true })
          props.close()
        }}
      />
    </>
  )
}
