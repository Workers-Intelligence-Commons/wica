// The rows of a room's menu that arrange the person's list (ADR 0057): keep the room among the
// favorites at the top, put it in a folder, or hide it. None of them changes what the room does,
// except that a hidden room sends no notification.

import type { Arranged } from '@workers-intelligence-commons/wica-client'
import {
  useAgents,
  useChannels,
  useConversations,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { useWords } from '../language/i18n.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { foldersOf } from '../shell/arranged.ts'
import { MenuRow } from '../ui/Menu.tsx'
import { Rename } from '../ui/Rename.tsx'

export function ArrangeRows(props: {
  readonly id: string
  /** How the person's list holds the room now. */
  readonly arranged: Arranged & { readonly organizationId?: string | null }
  readonly close: () => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const notice = useNotice()
  const { agents } = useAgents()
  const { channels } = useChannels()
  const { conversations } = useConversations()
  const { favorite, folder, hidden } = props.arranged
  // The folders that exist are one press away, so that a second room goes into "Kitchen" without
  // typing it again.
  const others = foldersOf(
    [...agents, ...channels, ...conversations],
    props.arranged.organizationId ?? null,
  ).filter((name) => name !== folder)
  const arrange = async (body: Parameters<typeof client.arrange>[1]) => {
    const done = await client.arrange(props.id, body)
    if (!done.ok) notice({ text: describe(done.failure), warn: true })
    return done.ok ? null : describe(done.failure)
  }
  return (
    <>
      <MenuRow
        icon="sparkle"
        label={favorite === true ? t('rooms:unfavorite') : t('rooms:favorite')}
        onPress={() => {
          void arrange({ favorite: favorite !== true })
          props.close()
        }}
      />
      {others.map((name) => (
        <MenuRow
          key={name}
          icon="list"
          label={t('rooms:putIn', { folder: name })}
          onPress={() => {
            void arrange({ folder: name })
            props.close()
          }}
        />
      ))}
      <Rename
        row
        glyph="plus"
        label={t('rooms:folder')}
        icon={t('rooms:putInNew')}
        value=""
        save={(value) => arrange({ folder: value })}
      />
      {folder ? (
        <MenuRow
          icon="list"
          label={t('rooms:takeOut', { folder })}
          onPress={() => {
            void arrange({ folder: '' })
            props.close()
          }}
        />
      ) : null}
      <MenuRow
        icon={hidden === true ? 'eye' : 'eye-slash'}
        label={hidden === true ? t('rooms:showInList') : t('rooms:hideFromList')}
        onPress={() => {
          void arrange({ hidden: hidden !== true })
          props.close()
        }}
      />
    </>
  )
}
