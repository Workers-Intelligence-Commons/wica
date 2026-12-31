// The pile of stories, closed, in the middle of the hall (the wica-interface skill, "What waits is a
// pile of stories"): how many there are, the one button that opens them, and around it the crabs of
// the Wicamarades that have something to say. The crabs want the place nearest to it, and the
// person plays with them (crowd/play.ts); a click on one opens its story.

import { Button } from '@workers-intelligence-commons/components'
import type { PersonView } from '@workers-intelligence-commons/wica-client/api'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Pressable } from 'react-native'
import { useWords } from '../language/i18n.ts'
import { explains } from '../explain/explanations.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { LiveCrab } from './Avatar.tsx'
import { Face } from '../people/Face.tsx'
import { type Play, startPlay } from './crowd/play.ts'
import { crowdOf, keyOf, pileWords, type Story } from './waiting.ts'

/** How many crabs crowd around the pile; the button opens the stories of the others too. */
const CRABS_SHOWN = 30
/** The size a crab is cut at, before the hall scales it to the room it has. */
const CRAB_SIZE = 112

type InCrowd = {
  readonly agent: { readonly id: string; readonly name: string }
  readonly face?: PersonView
  readonly story: Story
}

/** Who asks to be a contact, or shared a channel, which has no crab. */
const facesOf = (stories: readonly Story[]): InCrowd[] =>
  stories.flatMap((story): InCrowd[] => {
    const face =
      story.kind === 'contact'
        ? story.person
        : story.kind === 'credit'
          ? story.asked.person
          : story.kind === 'account'
            ? { id: story.request.email, name: story.request.email, username: null }
            : story.kind === 'given' && story.agent === undefined
              ? story.given.by
              : null
    return face === null ? [] : [{ agent: { id: keyOf(story), name: face.name }, face, story }]
  })

export function Pile(props: {
  readonly stories: readonly Story[]
  /** Whether something, such as the stories, covers the hall. */
  readonly covered: boolean
  /** Opens the stories from the one under this key. */
  readonly onOpen: (key: string) => void
  readonly onLater: () => void
}) {
  const t = useWords()
  const { stories, covered, onOpen } = props
  const zone = useRef<unknown>(null)
  const pile = useRef<unknown>(null)
  const play = useRef<Play | null>(null)
  // People come as they are, among the crabs.
  const crowd: readonly InCrowd[] = [...facesOf(stories), ...crowdOf(stories)].slice(0, CRABS_SHOWN)
  const words = pileWords(stories)
  const [first] = stories
  // Before the page shows, so that no crab is seen away from its place.
  useLayoutEffect(() => {
    const started = startPlay(zone.current as HTMLElement, pile.current as HTMLElement)
    play.current = started
    return () => started.stop()
  }, [])
  const who = crowd.map(({ agent }) => agent.id).join('\n')
  useLayoutEffect(() => play.current?.have(who === '' ? [] : who.split('\n')), [who])
  useEffect(() => play.current?.show(!covered), [covered])
  return (
    <WebView
      {...explains('pile')}
      ref={zone}
      style={classes('wica-gathering')}
      {...(covered ? { inert: true } : {})}
    >
      <WebView ref={pile} style={classes('wica-pile')}>
        <WebView style={classes('wica-focal wica-pile-top')}>
          <WebText role="heading" aria-level={2} style={classes('wica-pile-title')}>
            {words.title}
          </WebText>
          {words.asks === null ? null : (
            <WebText style={classes('wica-hall-calm')}>{words.asks}</WebText>
          )}
          <Button
            variant="primary"
            onClick={() => first && onOpen(keyOf(first))}
            label={stories.length === 1 ? t('hall:openIt') : t('hall:openThem')}
          />
        </WebView>
        <Button variant="quiet" onClick={props.onLater} label={t('hall:later')} />
      </WebView>
      {crowd.map(({ agent, face, story }) => (
        <Pressable
          key={agent.id}
          role="button"
          aria-label={t('hall:seeWhat', { name: agent.name })}
          onPress={() => onOpen(keyOf(story))}
          {...{ dataSet: { crab: agent.id, ...(face === undefined ? {} : { person: '' }) } }}
          style={classes('wica-pointing wic-focus')}
        >
          <WebView style={classes('wica-pointing-crab')}>
            {face === undefined ? (
              <LiveCrab id={agent.id} size={CRAB_SIZE} />
            ) : (
              <WebView style={classes('wica-pointing-face')}>
                <Face person={face} size={CRAB_SIZE * 0.7} />
              </WebView>
            )}
            <WebView style={classes('wica-pointing-dizzy')} />
          </WebView>
          <WebText style={classes('wica-pointing-name')} aria-hidden>
            {agent.name}
          </WebText>
        </Pressable>
      ))}
    </WebView>
  )
}
