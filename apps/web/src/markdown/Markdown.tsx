// A reply written in Markdown, drawn on the web by Streamdown (streamdown.ai) as it streams.
// Streamdown cuts the reply into blocks, parses only the block that changes, and closes what a
// piece still arriving leaves open, such as a bold or a code fence. Wica gives it its own pieces:
// links that open only web pages and email, images shown as links, headings under the page's
// title, code coloured in the design system's inks, and math set by KaTeX. Raw HTML stays text.
// The stylesheet `styles.css` sets the type and the inks of Streamdown's elements under
// `.wica-markdown`, and lays out its tables to fit the column.
//
// Streamdown draws elements of a web page, so this file is for the web, and Wica's own pieces
// are React Native components, as everywhere in the interface. `Markdown.native.tsx` shows the
// text plainly on iOS and Android.

import {
  type ComponentProps,
  createContext,
  type JSX,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { StyleSheet, Text, type TextStyle, View } from 'react-native'
import {
  type Components,
  type CustomRendererProps,
  defaultRehypePlugins,
  defaultRemarkPlugins,
  type ExtraProps,
  type PluginConfig,
  Streamdown,
  type StreamdownProps,
} from 'streamdown'
import { color, space, text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { codeInInks } from './highlight.ts'
import { safeHref } from './links.ts'
import { loadKatex, mathMarkup, remarkMath, setFittingMath } from './math.ts'
import { rehypeTableColumns } from './tables.ts'

/** A reply in Markdown; `streaming` while its text still grows. */
export function Markdown(props: { readonly text: string; readonly streaming?: boolean }) {
  const streaming = props.streaming === true
  return (
    <Streaming value={streaming}>
      <Streamdown
        className="wica-markdown"
        mode="streaming"
        // A finished reply is read as written; only a reply still arriving is completed.
        parseIncompleteMarkdown={streaming}
        isAnimating={streaming}
        components={components}
        plugins={plugins}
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
    </Streaming>
  )
}

/** Whether the reply around a piece still streams. */
const Streaming = createContext(false)

const linkSafety = { enabled: false }

/** Math in `$$`, after GitHub's additions: tables, strikethrough, task lists, bare links. */
const remarkPlugins: StreamdownProps['remarkPlugins'] = [
  ...Object.values(defaultRemarkPlugins),
  remarkMath as never,
]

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
      hrefAttrs={{ target: '_blank', rel: 'noreferrer noopener' }}
      style={styles.link}
    >
      {children}
    </WebText>
  )
}

/** An image of a reply shows as a link to it: loading it would tell its server who reads. */
function Image({ src, alt }: Props<'img'>) {
  const label = `Image: ${alt || 'no description'}`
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

/** Code inside the text, or a formula in `$$` inside the text. */
function InlineCode({ className, children }: Props<'code'>) {
  if (className?.split(' ').includes('language-math') === true)
    return <MathView tex={String(children ?? '')} display={false} />
  return (
    <WebText role="code" style={styles.inlineCode}>
      {children}
    </WebText>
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

/** A formula on its own line: a `$$` fence, or a fence in the language `math`. */
function MathBlock(props: CustomRendererProps) {
  // A fence's code ends with its last line's break.
  return <MathView tex={props.code.replace(/\n+$/u, '')} display />
}

const plugins: PluginConfig = {
  code: codeInInks,
  renderers: [{ language: 'math', component: MathBlock }],
}

/** A formula set by KaTeX, shown as its TeX source until KaTeX has loaded. */
function MathView(props: { readonly tex: string; readonly display: boolean }): ReactNode {
  const box = useRef<unknown>(null)
  const streaming = useContext(Streaming)
  const [markup, setMarkup] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void loadKatex().then((katex) => {
      if (current) setMarkup(mathMarkup(katex, props.tex, props.display, streaming))
    })
    return () => {
      current = false
    }
  }, [props.tex, props.display, streaming])
  useEffect(() => {
    // On the web, React Native's components are elements of the page, which take the MathML.
    if (markup !== null && box.current !== null)
      return setFittingMath(box.current as HTMLElement, markup, props.display)
  }, [markup, props.display])
  if (markup === null)
    return props.display ? (
      <View style={styles.displayMath}>
        <WebText role="code" style={[text.ledger, wraps]}>
          {props.tex}
        </WebText>
      </View>
    ) : (
      <WebText role="code" style={styles.inlineCode}>
        {props.tex}
      </WebText>
    )
  return props.display ? (
    <View key="set" ref={box as never} style={styles.displayMath} />
  ) : (
    <Text key="set" ref={box as never} style={inherits} />
  )
}

/** Text outside React Native's own text takes the type of the reply around it. */
const inherits = {
  fontFamily: 'inherit',
  fontSize: 'inherit',
  lineHeight: 'inherit',
} as unknown as TextStyle

const styles = StyleSheet.create({
  link: { ...text.link, ...wraps },
  inlineCode: {
    fontFamily: text.ledger.fontFamily,
    fontSize: 16,
    color: color.ink,
    backgroundColor: color.paperRaised,
    paddingHorizontal: 3,
    ...wraps,
  },
  displayMath: { alignItems: 'center', paddingVertical: space[2] },
})
