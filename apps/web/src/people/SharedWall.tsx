// What several people bring to the wall of a room: who else is in it and the way to share it, or
// whose it is; and the menu of a room of someone else.

import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { navigate } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { MenuRow } from '../ui/Menu.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { OnTheWall, pageOf, useMates } from './Face.tsx'
import { firstNameOf, handleOf, useIsGuest, usePeople } from './people.ts'
import { type Shareable, ShareWindow } from './ShareWindow.tsx'
import { type Standing, useStanding } from './standing.ts'

/** Whose the room is, when it is not the person's, and what they may do with it. */
export function ofWords({ owner, talks, manages }: Standing): string {
  if (owner === null) return ''
  if (!talks) return `${handleOf(owner)} lets you read it`
  return manages ? `Of ${handleOf(owner)}, and you manage it too` : `Of ${handleOf(owner)}`
}

export function SharedWall(props: {
  readonly shared: Shareable
  /** The Wicamarades of a channel. */
  readonly members?: readonly string[]
  /** What opens in place of the window that shares, such as who is in a channel. */
  readonly onOpen?: () => void
}) {
  const { shared, onOpen } = props
  const standing = useStanding(shared.id)
  const guest = useIsGuest()
  const mates = useMates(shared.id, props.members)
  const [open, setOpen] = useState(false)
  if (guest)
    return standing.owner === null ? null : (
      <WebText style={classes('wica-handle')}>
        {standing.talks
          ? `${firstNameOf(standing.owner)} can read what you write here, and pays for you.`
          : `${firstNameOf(standing.owner)} lets you read this.`}
      </WebText>
    )
  const show = onOpen ?? (() => setOpen(true))
  const says = ofWords(standing)
  return (
    <WebView style={classes('wica-in')}>
      <OnTheWall mates={mates} {...(standing.manages ? { onMore: show } : {})} />
      {says === '' ? null : <WebText style={classes('wica-handle')}>{says}</WebText>}
      {standing.manages ? (
        <Button variant="quiet" onClick={show} label={onOpen === undefined ? 'Share' : 'Invite'} />
      ) : null}
      {standing.manages && onOpen === undefined ? (
        <ShareWindow shared={shared} open={open} onClose={() => setOpen(false)} />
      ) : null}
    </WebView>
  )
}

/** What the menu of a room of someone else ends with: its owner, and the way out of it. */
export function TheirRows(props: {
  readonly shared: Pick<Shareable, 'kind' | 'id' | 'name'>
  readonly close: () => void
}) {
  const { shared, close } = props
  const client = useWicaClient()
  const notice = useNotice()
  const { reload } = useAround()
  const { me } = usePeople()
  const { owner } = useStanding(shared.id)
  if (owner === null || me === null) return null
  const page = pageOf(owner)
  const leave = async () => {
    const left = await client.takeAccess(shared.kind, shared.id, {
      with: { kind: 'person', id: me.id },
    })
    if (!left.ok) return notice({ text: describe(left.failure), warn: true })
    notice({ text: `${shared.name} is off your list. ${firstNameOf(owner)} can share it again.` })
    navigate({ page: 'home' })
    await reload()
  }
  return (
    <>
      {page === null ? null : (
        <MenuRow
          icon="user-circle"
          label={`The page of ${firstNameOf(owner)}`}
          onPress={() => {
            close()
            navigate(page)
          }}
        />
      )}
      <MenuRow
        icon="sign-out"
        label="Take it off my list"
        onPress={() => {
          close()
          void leave()
        }}
      />
    </>
  )
}
