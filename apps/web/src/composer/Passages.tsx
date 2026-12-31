// The passages of a text that a message comments on (ADR 0073), each a small piece of paper with the
// name of the text and its first words: over the field of the message being written, and in the
// messages sent. A press opens the text at the passage.

import { useWords } from '../language/i18n.ts'
import { TextArea } from '@workers-intelligence-commons/components'
import {
  beginningOf,
  type PassageRef,
  stretchesOf,
} from '@workers-intelligence-commons/wica-client/passage'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { Markdown } from '../markdown/Markdown.tsx'
import { useShelfPlace } from '../shelf/place.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { Paragraphs as Plain } from '../ui/kit.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import type { Comments } from './comments.ts'

/** Removes the passage and leaves the words about it. */
type Remove = () => void

function PassagePaper(props: { readonly about: PassageRef; readonly onRemove?: Remove }) {
  const t = useWords()

  const { about } = props
  const place = useShelfPlace()
  const [told, setTold] = useState(false)
  const there =
    place !== null &&
    (place.isLoading || [...place.things, ...place.taken].some(({ id }) => id === about.thing))
  const begins = beginningOf(about.words)
  return (
    <WebView style={classes('wica-passage-place')}>
      <WebView style={classes('wica-passage')}>
        <WebPressable
          role="button"
          aria-label={t('composer:passageOf', { name: about.name, begins })}
          {...(there ? {} : { 'aria-expanded': told })}
          style={classes('wica-passage-open wic-focus')}
          onPress={() => (there ? place.point(about) : setTold(!told))}
        >
          <WebText style={classes('wica-passage-name')}>{about.name}</WebText>
          <WebText style={classes('wica-passage-words')}>{begins}</WebText>
        </WebPressable>
        {props.onRemove === undefined ? null : (
          <IconButton
            icon="x"
            label={t('composer:removeThisPassage')}
            size={16}
            tip="left"
            onPress={props.onRemove}
          />
        )}
      </WebView>
      {told && !there ? (
        <WebView role="status" style={classes('wica-passage-gone')}>
          <WebText style={classes('wica-passage-note')}>
            {place === null
              ? t('composer:thisTextCannotBeOpenedHere')
              : t('composer:thisTextIsNotOnThe')}
          </WebText>
          <WebView style={classes('wica-passage-whole')}>
            <Markdown text={about.words} />
          </WebView>
        </WebView>
      ) : null}
    </WebView>
  )
}

/** The words as they were written, with what they quote as a quote. */
const Paragraphs = (props: { readonly text: string }) =>
  /^ {0,3}>/mu.test(props.text) ? <Markdown text={props.text} /> : <Plain text={props.text} />

/** The words of a message, with the passages it comments on where they stand in it. */
export function Spoken(props: { readonly text: string }) {
  const stretches = stretchesOf(props.text)
  if (stretches.every(({ about }) => about === null)) return <Paragraphs text={props.text} />
  return (
    <WebView style={classes('wica-said')}>
      {stretches.map(({ about, text }, i) => (
        <WebView key={i} style={classes('wica-said-about')}>
          {about === null ? null : <PassagePaper about={about} />}
          {text === '' ? null : <Paragraphs text={text} />}
        </WebView>
      ))}
    </WebView>
  )
}

/** What the message being written comments on, over its field. */
export function PassagesWritten(props: {
  readonly comments: Comments
  readonly onText: (index: number, text: string) => void
  readonly onRemove: (index: number) => void
  /** Goes on in the field of the message. */
  readonly onDone: () => void
}) {
  const t = useWords()

  const { before, about } = props.comments
  const list = useRef<HTMLDivElement | null>(null)
  // The last one written is the nearest to the field.
  useEffect(() => {
    if (list.current !== null) list.current.scrollTop = list.current.scrollHeight
  }, [before.length])
  if (before.length === 0 && about === null) return null
  return (
    <WebView
      role="group"
      aria-label={t('composer:passagesYouCommentOn')}
      style={classes('wica-passages-written')}
    >
      {before.length === 0 ? null : (
        <WebView ref={list} style={classes('wica-passages-before')}>
          {before.map((it, i) => (
            <WebView key={i} style={classes('wica-said-about')}>
              {it.about === null ? null : (
                <PassagePaper about={it.about} onRemove={() => props.onRemove(i)} />
              )}
              <TextArea
                label={
                  it.about === null
                    ? t('composer:theWordsBefore')
                    : t('composer:about', { words: beginningOf(it.about.words) })
                }
                className="wica-bare-field wica-passage-field"
                rows={1}
                value={it.text}
                onChange={(event) => props.onText(i, event.target.value)}
                onKeyDown={(event: KeyboardEvent) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing)
                    return
                  event.preventDefault()
                  props.onDone()
                }}
              />
            </WebView>
          ))}
        </WebView>
      )}
      {about === null ? null : (
        <PassagePaper about={about} onRemove={() => props.onRemove(before.length)} />
      )}
    </WebView>
  )
}
