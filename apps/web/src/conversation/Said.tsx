// What a call sent or received, said for someone who has never seen code: a line for each thing,
// with the exact text one step deeper, for who wants it (the wica-interface skill, "The whole
// conversation, in the order it happened").

import { useWords } from '../language/i18n.ts'
import { Button } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { classes, WebText, WebView } from '../ui/web.ts'
import type { Line, Plain } from './plain.ts'

/** How much of what a call sent or received shows before the person asks for all of it. */
export const SAID_SHOWN = 1200

/** The deepest level that is set back further; the lines below it stay at its depth. */
const DEEPEST = 4

/**
 * The first lines of `lines` that hold at most `max` characters, with `cut` when some were left
 * out. The line that crosses the limit is shortened.
 */
export function firstLines<L extends { readonly value: string }>(
  lines: readonly L[],
  all: boolean,
  max: number,
): { readonly lines: readonly L[]; readonly cut: boolean } {
  if (all) return { lines, cut: false }
  const shown: L[] = []
  let left = max
  for (const line of lines) {
    if (left <= 0) return { lines: shown, cut: true }
    if (line.value.length <= left) {
      shown.push(line)
      left -= line.value.length
    } else {
      shown.push({ ...line, value: `${line.value.slice(0, left).trimEnd()}…` })
      return { lines: shown, cut: true }
    }
  }
  return { lines: shown, cut: false }
}

/** One line: the name of the thing, in bold, and what it holds. */
export function SaidLine(props: { readonly line: Line }) {
  const { name, value, level } = props.line
  return (
    <WebView role="listitem" style={classes(`wica-line wica-level-${Math.min(level, DEEPEST)}`)}>
      <WebText style={classes('wica-line-text')}>
        {name === null ? null : (
          <WebText style={classes('wica-line-name')}>{value === '' ? name : `${name}:`}</WebText>
        )}
        {name === null || value === '' ? '' : ' '}
        {value}
      </WebText>
    </WebView>
  )
}

/** A text as lines, and under them the end that is missing and the text as it was written. */
export function Said(props: { readonly plain: Plain; readonly nothing: string }) {
  const t = useWords()

  const { plain } = props
  const [all, setAll] = useState(false)
  const [written, setWritten] = useState(false)
  const shown = firstLines(plain.lines, all, SAID_SHOWN)
  return (
    <WebView style={classes('wica-said')}>
      {plain.lines.length === 0 ? (
        <WebText style={classes('wica-line-text')}>{props.nothing}</WebText>
      ) : (
        <WebView role="list" style={classes('wica-lines')}>
          {shown.lines.map((line, i) => (
            <SaidLine key={i} line={line} />
          ))}
        </WebView>
      )}
      {plain.cut ? (
        <WebText style={classes('wica-said-note')}>{t('conversation:theEndOfItIsMissing')}</WebText>
      ) : null}
      <WebView style={classes('wica-said-more')}>
        {shown.cut || all ? (
          <Button
            variant="quiet"
            onClick={() => setAll(!all)}
            label={all ? t('conversation:showLess') : t('conversation:showAllOfIt')}
          />
        ) : null}
        {plain.raw === null ? null : (
          <Button
            variant="quiet"
            onClick={() => setWritten(!written)}
            label={
              written ? t('conversation:hideTheExactText') : t('conversation:showTheExactText')
            }
          />
        )}
      </WebView>
      {written && plain.raw !== null ? (
        <WebText role="code" style={classes('wica-exchanged')}>
          {plain.raw}
        </WebText>
      ) : null}
    </WebView>
  )
}
