// The versions of a message the person edited, or whose reply they asked again (ADR 0061): which
// one shows, out of how many, and a button to the one before and the one after. Switching shows
// that version of the message and everything under it, which the agent then goes on from.

import { useWords } from '../language/i18n.ts'
import type { Versions as Found } from '@workers-intelligence-commons/wica-client'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

export function Versions(props: {
  readonly versions: Found
  /** Shows the version at this position of `versions.journals`. */
  readonly onShow: (journal: number) => void
  /** A switch is under way, or the Wicamarade works on the version shown. */
  readonly busy: boolean
}) {
  const t = useWords()

  const { journals, index } = props.versions
  const go = (to: number) => {
    const journal = journals[to]
    if (journal !== undefined) props.onShow(journal)
  }
  return (
    <WebView
      role="group"
      aria-label={t('conversation:versionsOfThisMessage')}
      style={classes('wica-versions')}
    >
      <IconButton
        icon="caret-right"
        look="wica-versions-before"
        label={t('conversation:showTheVersionBefore')}
        disabled={index === 0 || props.busy}
        onPress={() => go(index - 1)}
      />
      <WebText
        style={classes('wica-versions-count')}
      >{`${index + 1} / ${journals.length}`}</WebText>
      <IconButton
        icon="caret-right"
        label={t('conversation:showTheVersionAfter')}
        disabled={index === journals.length - 1 || props.busy}
        onPress={() => go(index + 1)}
      />
    </WebView>
  )
}
