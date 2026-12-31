// A reply written in Markdown, drawn on the web by Streamdown (streamdown.ai) as it streams.
// Streamdown cuts the reply into blocks, parses only the block that changes, and closes what a
// piece still arriving leaves open, such as a bold or a code fence. Wica gives it its own pieces:
// links that open only web pages and email, images shown as links, headings under the page's
// title, and Streamdown's code and math plugins, with code coloured in the design system's inks
// and math set by KaTeX. Raw HTML stays text.
// The stylesheet `styles.css` sets the type and the inks of Streamdown's elements under
// `.wica-markdown`, and lays out its tables to fit the column.
//
// Streamdown draws elements of a web page, so this file is for the web, and Wica's own pieces
// are React Native components, as everywhere in the interface. `Markdown.native.tsx` shows the
// text plainly on iOS and Android.

import { type ComponentProps, createContext, type JSX, useContext, useEffect, useId } from 'react'
import { StyleSheet, type TextStyle, View } from 'react-native'
import {
  type Components,
  defaultRehypePlugins,
  defaultRemarkPlugins,
  type ExtraProps,
  type PluginConfig,
  Streamdown,
  type StreamdownProps,
} from 'streamdown'
import { useWords } from '../language/i18n.ts'
import { Caught } from '../ui/Caught.tsx'
import { letters } from '../ui/letters.ts'
import { color, text } from '../ui/theme.ts'
import { classes, WebPressable, WebText } from '../ui/web.ts'
import { codeInInks } from './highlight.ts'
import { safeHref } from './links.ts'
import { keepFormulasFitting, mathInReply, mathWhileStreaming } from './math.ts'
import { rehypeTableColumns } from './tables.ts'

type Reply = { readonly text: string; readonly streaming?: boolean }

/**
 * A reply in Markdown; `streaming` while its text still grows. Streamdown loads the piece that
 * draws a code block the first time a reply has one, so when that piece cannot load, as while Wica
 * is out of reach, the reply shows as it was written.
 */
export function Markdown(props: Reply) {
  return (
    <Caught instead={<WebText style={styles.plain}>{props.text}</WebText>}>
      <Drawn {...props} />
    </Caught>
  )
}

/**
 * Draws a code block nobody sees, so that the piece that draws one loads with the page, and a room
 * opened later with Wica out of reach still shows its code.
 */
export function ReadyMarkdown() {
  return (
    <View aria-hidden style={styles.unseen}>
      <Markdown text={'```text\n \n```'} />
    </View>
  )
}

function Drawn(props: Reply) {
  const streaming = props.streaming === true
  const ticks = useContext(TickContext) !== null
  // Streamdown takes no ref, so its element is found by a name of its own.
  const id = useId()
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(`[data-reply="${CSS.escape(id)}"]`)
    if (root !== null) return keepFormulasFitting(root)
  }, [id])
  return (
    <Streamdown
      data-reply={id}
      className="wica-markdown"
      mode="streaming"
      // A finished reply is read as written; only a reply still arriving is completed.
      parseIncompleteMarkdown={streaming}
      isAnimating={streaming}
      components={ticks ? tickable : components}
      plugins={streaming ? pluginsWhileStreaming : plugins}
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      // Streamdown's buttons, line numbers and inner scrolling stay off: a code block or a table
      // grows with its content, and the conversation is the only thing that scrolls.
      controls={false}
      lineNumbers={false}
      codeBlockMaxHeight={0}
      tableMaxHeight={0}
      // A link opens in a new tab at once, like every link of Wica.
      linkSafety={linkSafety}
    >
      {props.text}
    </Streamdown>
  )
}

const linkSafety = { enabled: false }

/** GitHub's additions: tables, strikethrough, task lists, bare links. */
const remarkPlugins: StreamdownProps['remarkPlugins'] = Object.values(defaultRemarkPlugins)

/**
 * Streamdown's sanitizer, without `raw`, so raw HTML stays text and never runs, and without
 * `harden`, which writes "[blocked]" after a link it refuses: `Link` below leaves such a link as
 * its text instead. Then the columns of each table and their names, for its layout.
 */
const rehypePlugins: StreamdownProps['rehypePlugins'] = [
  defaultRehypePlugins.sanitize!,
  defaultRehypePlugins.undoubleClobberPrefix!,
  rehypeTableColumns as never,
]

/**
 * The props Streamdown gives a component of `Tag`, without its `ref`: Streamdown's types may come
 * from another copy of React's types, whose refs do not match ours.
 */
type Props<Tag extends keyof JSX.IntrinsicElements> = Omit<ComponentProps<Tag>, 'ref'> & ExtraProps

/**
 * The fragments of a reply's footnotes, which lead from a note's number to the note and back: the
 * sanitizer gives every name of the reply this start, so they never reach Wica's own names.
 */
const FOOTNOTE = /^#user-content-fn(?:ref)?-[\w-]+$/u

/** A link of a reply, which opens in a new tab; one to an address it may not open stays text. */
function Link({ href, id, children }: Props<'a'>) {
  if (href !== undefined && FOOTNOTE.test(href))
    return (
      <WebText href={href} {...(id === undefined ? {} : { nativeID: id })} style={styles.link}>
        {children}
      </WebText>
    )
  const safe = href === undefined ? null : safeHref(href)
  if (safe === null) return <>{children}</>
  return (
    <WebText
      href={safe}
      // no translation: what the browser reads.
      hrefAttrs={{ target: '_blank', rel: 'noreferrer noopener' }}
      style={styles.link}
    >
      {children}
    </WebText>
  )
}

/** An image of a reply shows as a link to it: loading it would tell its server who reads. */
function Image({ src, alt }: Props<'img'>) {
  const t = useWords()
  const label = t('common:image', { what: alt || t('common:noDescription') })
  return typeof src === 'string' ? <Link href={src}>{label}</Link> : <>{label}</>
}

/** A long word of a heading, a link or a piece of code wraps anywhere rather than widen the reply. */
const wraps = { overflowWrap: 'anywhere' } as TextStyle

const headingStyles = [text.title, text.pageTitle, text.cue, text.cue, text.cue, text.cue]

/** A heading of a reply, one level under the page's own title. */
const heading = (depth: number) =>
  function Heading({ children }: Props<'h1'>) {
    return (
      <WebText
        role="heading"
        aria-level={Math.min(depth + 1, 6)}
        style={[headingStyles[depth - 1], wraps]}
      >
        {children}
      </WebText>
    )
  }

/** Code inside the text. */
function InlineCode({ children }: Props<'code'>) {
  return (
    <WebText role="code" style={styles.inlineCode}>
      {children}
    </WebText>
  )
}

/**
 * What a press on the box of a thing to do does, in a text the person may change: it gets the box,
 * whose place among those of its text says which one it is. `null` where nobody ticks anything.
 */
export const TickContext = createContext<((box: HTMLElement) => void) | null>(null)

/** The box of a thing to do. */
function Box({ checked }: Props<'input'>) {
  const t = useWords()
  const tick = useContext(TickContext)
  // A press by the keyboard is told by the page, so the box is found from what was pressed.
  const press = (target: unknown) => {
    const box = (target as HTMLElement).closest<HTMLElement>('.wica-tick')
    if (box !== null) tick?.(box)
  }
  return (
    <WebPressable
      role="checkbox"
      aria-checked={checked === true}
      aria-label={checked === true ? t('common:ticked') : t('common:toDo')}
      style={classes('wica-tick wic-focus')}
      onPress={(event) => press(event.target)}
      onKeyDown={(pressed) => {
        const event = pressed as unknown as KeyboardEvent
        if (event.key !== ' ') return
        event.preventDefault()
        press(event.target)
      }}
    />
  )
}

const components: Components = {
  a: Link,
  img: Image,
  h1: heading(1),
  h2: heading(2),
  h3: heading(3),
  h4: heading(4),
  h5: heading(5),
  h6: heading(6),
  inlineCode: InlineCode,
}

/** In a text the person may change, whose boxes they tick. */
const tickable: Components = { ...components, input: Box }

const plugins: PluginConfig = { code: codeInInks, math: mathInReply }
const pluginsWhileStreaming: PluginConfig = { code: codeInInks, math: mathWhileStreaming }

const styles = StyleSheet.create({
  plain: { ...text.body, ...wraps, whiteSpace: 'pre-wrap' } as TextStyle,
  unseen: { display: 'none' },
  link: { ...text.link, ...wraps },
  inlineCode: {
    fontFamily: text.ledger.fontFamily,
    ...letters(16),
    color: color.ink,
    backgroundColor: color.paperRaised,
    paddingHorizontal: 3,
    ...wraps,
  },
})
