// Under a reply: what it cost and how it was made, behind one icon (ADR 0033), and its actions.

import { useWords } from '../language/i18n.ts'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { reveal } from './in-sight.ts'
import type { Detail } from './stats.ts'

export function ReplyFooter(props: {
  readonly actions: ReactNode
  /** The reply's details, or the provider's own words under a failure. */
  readonly details: readonly Detail[] | string | undefined
  /** The words of the icon that unfolds the details. */
  readonly detailsLabel?: string
}) {
  const t = useWords()

  const [open, setOpen] = useState(false)
  // Escape folds what the footer opened, as it closes every other sheet.
  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const fold = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', fold)
    return () => document.removeEventListener('keydown', fold)
  }, [open])
  // What opens under the reply comes into sight, even at the bottom of the conversation.
  const box = useRef<unknown>(null)
  useEffect(() => {
    if (open) reveal(box.current)
  }, [open])
  if (props.details === undefined && props.actions === null) return null
  return (
    <WebView ref={box as never} style={classes('wica-footer')}>
      <WebView style={classes('wica-footer-icons')}>
        {props.details === undefined ? null : (
          <IconButton
            icon="info"
            label={props.detailsLabel ?? t('conversation:detailsOfThisReply')}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        )}
        {props.actions}
      </WebView>
      {open && typeof props.details === 'string' ? (
        <WebText style={classes('wica-details')}>{props.details}</WebText>
      ) : open && Array.isArray(props.details) ? (
        <WebView
          role="list"
          aria-label={t('conversation:detailsOfThisReply')}
          style={classes('wica-facts')}
        >
          {(props.details as readonly Detail[]).map((detail) => (
            <WebView key={detail.label} role="listitem" style={classes('wica-fact')}>
              <WebText style={classes('wica-fact-label')}>{detail.label}</WebText>
              <WebText style={classes('wica-fact-value')}>{detail.value}</WebText>
            </WebView>
          ))}
        </WebView>
      ) : null}
    </WebView>
  )
}
