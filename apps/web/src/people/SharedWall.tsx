// What several people bring to the wall of a room: who else is in it and the way to share it, or
// whose it is; and the menu of a room of someone else.

import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { describe } from '../failures.ts'
import { say, useWords } from '../language/i18n.ts'
import { navigate } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { MenuRow } from '../ui/Menu.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { OnTheWall, pageOf, useMates } from './Face.tsx'
import { firstNameOf, handleOf, useIsGuest, usePeople } from './people.ts'
import type { Shareable } from './ShareWindow.tsx'
import { type Standing, useStanding } from './standing.ts'

/** Whose the room is, when it is not the person's, and what they may do with it. */
export function ofWords({ owner, talks, manages }: Standing): string {
  if (owner === null) return ''
  if (!talks) return say('people:letsRead', { who: handleOf(owner) })
  return say(manages ? 'people:ofManaged' : 'people:ofOwner', { who: handleOf(owner) })
}

export function SharedWall(props: {
  readonly shared: Shareable
  /** The Wicamarades of a channel. */
  readonly members?: readonly string[]
  /** Opens who is in a channel. */
  readonly onOpen?: () => void
}) {
  const t = useWords()
  const { shared, onOpen } = props
  const standing = useStanding(shared.id)
  const guest = useIsGuest()
  const mates = useMates(shared.id, props.members)
  if (guest)
    return standing.owner === null ? null : (
      <WebView style={classes('wica-in')}>
        <WebText style={classes('wica-handle')}>
          {standing.talks
            ? t('people:guestTalks', { name: firstNameOf(standing.owner) })
            : t('people:guestReads', { name: firstNameOf(standing.owner) })}
        </WebText>
      </WebView>
    )
  const says = ofWords(standing)
  const invite = standing.manages ? onOpen : undefined
  // Nobody else is in it: the wall keeps its height for the conversation.
  if (invite === undefined && says === '' && mates.every((mate) => mate.kind === 'link'))
    return null
  return (
    <WebView style={classes('wica-in')}>
      <OnTheWall mates={mates} {...(invite === undefined ? {} : { onMore: invite })} />
      {says === '' ? null : <WebText style={classes('wica-handle')}>{says}</WebText>}
      {invite === undefined ? null : (
        <Button variant="quiet" onClick={invite} label={t('people:invite')} />
      )}
    </WebView>
  )
}

/** What the menu of a room of someone else ends with: its owner, and the way out of it. */
export function TheirRows(props: {
  readonly shared: Pick<Shareable, 'kind' | 'id' | 'name'>
  readonly close: () => void
}) {
  const t = useWords()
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
    notice({ text: t('people:offList', { room: shared.name, name: firstNameOf(owner) }) })
    navigate({ page: 'home' })
    await reload()
  }
  return (
    <>
      {page === null ? null : (
        <MenuRow
          icon="user-circle"
          label={t('people:pageOf', { name: firstNameOf(owner) })}
          onPress={() => {
            close()
            navigate(page)
          }}
        />
      )}
      <MenuRow
        icon="sign-out"
        label={t('people:takeOffList')}
        onPress={() => {
          close()
          void leave()
        }}
      />
    </>
  )
}
