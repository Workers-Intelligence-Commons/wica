// The rows of a room's menu that arrange the person's list (ADR 0057): keep the room among the
// favorites at the top, put it in a folder, or hide it. None of them changes what the room does,
// except that a hidden room sends no notification. They wait under one row of the menu.

import type { Arranged } from '@workers-intelligence-commons/wica-client'
import {
  useAgents,
  useChannels,
  useConversations,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { foldersOf } from '../shell/arranged.ts'
import { MenuRow, MenuRule } from '../ui/Menu.tsx'
import { Rename } from '../ui/Rename.tsx'
import { useReplaced } from '../ui/replaced.ts'
import { classes, WebView } from '../ui/web.ts'

/** How the person's list holds the room now. */
type Arranging = Arranged & { readonly organizationId?: string | null }

/**
 * The rows of a room's menu: its own rows, then the one that opens what arranges the list in their
 * place, with the way back, then the trash.
 */
export function RoomRows(props: {
  readonly id: string
  readonly arranged: Arranging
  readonly close: () => void
  /** The rows before. */
  readonly children: ReactNode
  /** The row that puts the room in the trash, last. */
  readonly trash: ReactNode
}) {
  const t = useWords()
  const [tidies, setTidies] = useState(false)
  const box = useRef<unknown>(null)
  const find = () => (box.current instanceof Element ? box.current : null)
  useReplaced(tidies ? 'tidy' : 'all', find)
  const was = useRef(tidies)
  useEffect(() => {
    if (was.current === tidies) return
    was.current = tidies
    // The row that was pressed has left: the focus goes to the first new one, or back to it.
    const row = tidies ? ':scope > button' : ':scope > .wica-tidy > button'
    find()?.querySelector<HTMLElement>(row)?.focus()
  }, [tidies])
  return (
    <WebView
      ref={box as never}
      role="group"
      aria-label={tidies ? t('rooms:tidy') : undefined}
      style={classes('wic-menu')}
    >
      {tidies ? (
        <>
          <MenuRow
            icon="arrow-left"
            label={t('conversation:back')}
            onPress={() => setTidies(false)}
          />
          <ArrangeRows id={props.id} arranged={props.arranged} close={props.close} />
        </>
      ) : (
        <>
          {props.children}
          <WebView style={classes('wica-tidy')}>
            <MenuRow icon="list" label={t('rooms:tidy')} opens onPress={() => setTidies(true)} />
          </WebView>
          <MenuRule />
          {props.trash}
        </>
      )}
    </WebView>
  )
}

function ArrangeRows(props: {
  readonly id: string
  readonly arranged: Arranging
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
        icon="sun"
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
