// Who else is in a room: small scraps with the initial of a person, small crabs for the
// Wicamarades, and how many more there are.

import type { PersonView } from '@workers-intelligence-commons/wica-client/api'
import { useAgents } from '@workers-intelligence-commons/wica-react'
import { Icon } from '@workers-intelligence-commons/icons'
import { Crab } from '@workers-intelligence-commons/wica-crab'
import { useMemo } from 'react'
import { Pressable, useWindowDimensions } from 'react-native'
import { Link } from '../Link.tsx'
import { useWords } from '../language/i18n.ts'
import type { Route } from '../navigation.ts'
import { useWears } from '../rooms/looks.tsx'
import { useRoomStates } from '../rooms/watch.tsx'
import { TABLET, UNFOLDED } from '../ui/layout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import {
  crabWords,
  isAlive,
  keyOfMate,
  livelyFirst,
  type Mate,
  matesIn,
  matesWords,
  shownOf,
} from './mates.ts'
import { handleOf, useIsGuest, usePeople, useSharedRoom } from './people.ts'

const INKS = ['ochre', 'red', 'ink'] as const
/** The ink of a person, the same wherever they show. */
const inkFor = (id: string) =>
  INKS[[...id].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 997, 7) % INKS.length]!

/** A person: the initial of their name, in their ink while they are here. */
export function Face(props: { readonly person: PersonView; readonly size: number }) {
  const { person, size } = props
  return (
    <WebView
      aria-hidden
      style={[
        classes(`wica-face wica-face-${inkFor(person.id)}${person.here ? ' wica-face-here' : ''}`),
        { width: size, height: size },
      ]}
    >
      <WebText style={[classes('wica-face-letter'), { fontSize: size * 0.52, lineHeight: size }]}>
        {[...person.name.trim()][0]?.toLocaleUpperCase() ?? '?'}
      </WebText>
    </WebView>
  )
}

/** The crab of a Wicamarade beside others, which works when it does there. */
export const MateCrab = (props: {
  readonly id: string
  readonly size: number
  readonly working?: boolean
}) => (
  <Crab
    seed={props.id}
    wears={useWears(props.id)}
    size={props.size}
    state={props.working === true ? 'working' : 'rest'}
  />
)

/** Who else is in the room `id`, whose Wicamarades are `members` when it is a channel. */
export function useMates(id: string, members: readonly string[] = []): readonly Mate[] {
  const people = usePeople()
  const room = useSharedRoom(id)
  const { agents } = useAgents()
  const states = useRoomStates()
  const own = useMemo(() => new Map(agents.map((agent) => [agent.id, agent.name])), [agents])
  return matesIn(room, members, people, own, (agent) =>
    [...states.values()].some(
      ({ seat, presence }) =>
        seat?.channel === id && seat.agent === agent && presence === 'working',
    ),
  )
}

/** Whether the list of rooms is folded into its narrow column, whose rows and doors hold less. */
function useFolded(): boolean {
  const { width } = useWindowDimensions()
  return width >= TABLET && width < UNFOLDED
}

/** Up to four of those who are in it, then how many more. */
export function Mates(props: {
  readonly mates: readonly Mate[]
  readonly size?: number
  readonly tip?: 'up' | 'down' | 'right'
}) {
  // The words of its tooltip follow the language.
  useWords()
  const { mates } = props
  const size = props.size ?? 22
  const folded = useFolded()
  if (mates.length === 0) return null
  const shown = shownOf(livelyFirst(mates), folded ? 2 : undefined)
  return (
    <WebView style={classes(`wica-mates wic-tipped wic-tip-${props.tip ?? 'right'}`)}>
      {shown.map((mate) => (
        <WebView
          key={keyOfMate(mate)}
          style={classes(`wica-mate${isAlive(mate) ? ' wica-mate-alive' : ''}`)}
        >
          {mate.kind === 'person' ? (
            <Face person={mate.person} size={size} />
          ) : mate.kind === 'crab' ? (
            <MateCrab id={mate.id} size={size + 4} working={mate.working} />
          ) : (
            <WebView
              style={[classes('wica-face wica-face-link'), { width: size, height: size }]}
              aria-hidden
            >
              <Icon name="globe" size={16} />
            </WebView>
          )}
        </WebView>
      ))}
      {mates.length > shown.length ? (
        <WebText style={classes('wica-mates-more')} aria-hidden>
          {`+${mates.length - shown.length}`}
        </WebText>
      ) : null}
      <WebText style={classes('wic-tip')} aria-hidden>
        {matesWords(mates)}
      </WebText>
    </WebView>
  )
}

/** Where someone's page is; `null` for a guest, who has none. */
export const pageOf = ({ username }: PersonView): Route | null =>
  username === null ? null : { page: 'person', username }

/** A person whose face leads to their page. */
export function FaceLink(props: { readonly person: PersonView; readonly size: number }) {
  const t = useWords()
  const { person } = props
  // A guest has the conversation they came for, and no other page.
  const guest = useIsGuest()
  const to = guest ? null : pageOf(person)
  const says = [
    person.name,
    person.username === null ? null : `@${person.username}`,
    person.here ? t('people:isHere') : null,
  ]
    .filter(Boolean)
    .join(', ')
  const inside = (
    <>
      <Face person={person} size={props.size} />
      <WebText style={classes('wic-tip')} aria-hidden>
        {says}
      </WebText>
    </>
  )
  const look = 'wica-face-place wic-tipped wic-tip-down'
  return to === null ? (
    <WebView role="img" aria-label={says} style={classes(look)}>
      {inside}
    </WebView>
  ) : (
    <Link to={to} label={t('people:openPage', { who: says })} classNames={`${look} wic-focus`}>
      {inside}
    </Link>
  )
}

/** Who else is in a room, on its wall: each face leads to its person, and the count opens them all. */
export function OnTheWall(props: {
  readonly mates: readonly Mate[]
  /** What opens when the count of the others is pressed. */
  readonly onMore?: () => void
}) {
  const t = useWords()
  const named = props.mates.filter((mate) => mate.kind !== 'link')
  const shown = shownOf(named)
  const more = named.length - shown.length
  if (shown.length === 0) return null
  return (
    <WebView style={classes('wica-wall-mates')}>
      {shown.map((mate) =>
        mate.kind === 'person' ? (
          <FaceLink key={mate.person.id} person={mate.person} size={30} />
        ) : mate.kind === 'crab' ? (
          <WebView
            key={mate.id}
            style={classes('wica-face-place wic-tipped wic-tip-down')}
            role="img"
            aria-label={crabWords(mate.name, mate.owner)}
          >
            <MateCrab id={mate.id} size={34} working={mate.working} />
            <WebText style={classes('wic-tip')} aria-hidden>
              {crabWords(mate.name, mate.owner)}
            </WebText>
          </WebView>
        ) : null,
      )}
      {more <= 0 ? null : props.onMore === undefined ? (
        <WebText style={classes('wica-mates-more')}>{`+${more}`}</WebText>
      ) : (
        <Pressable
          role="button"
          aria-label={t('people:seeOthers', { number: more })}
          onPress={props.onMore}
          style={classes('wica-face-place wic-focus')}
        >
          <WebText style={classes('wica-mates-more')}>{`+${more}`}</WebText>
        </Pressable>
      )}
    </WebView>
  )
}

/** Someone's name over their username. */
export const NameOf = (props: { readonly person: PersonView; readonly says?: string }) => (
  <WebView style={classes('wica-member-name')}>
    <WebText style={classes('wica-strong')}>{props.person.name}</WebText>
    <WebText style={classes('wica-handle')}>
      {[handleOf(props.person), props.says].filter(Boolean).join(', ')}
    </WebText>
  </WebView>
)
