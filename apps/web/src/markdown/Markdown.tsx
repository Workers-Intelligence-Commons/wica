// A reply written in Markdown, drawn with React Native components as it streams: the web gets real
// headings, lists, emphasis, code and links, and no HTML of the reply reaches the page. A block of
// the reply already written keeps its tree, so only the last block draws again as text arrives.

import { Fragment, memo, type ReactNode, useEffect, useRef, useState } from 'react'
import { Platform, StyleSheet, Text, type TextStyle, View } from 'react-native'
import { color, space, text } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { type CodeToken, highlight, type Ink } from './highlight.ts'
import { safeHref } from './links.ts'
import { loadKatex, mathMarkup, setFittingMath } from './math.ts'
import {
  BlockCache,
  type Definition,
  type List,
  type ListItem,
  type OpenCode,
  type PhrasingContent,
  type Root,
  type RootContent,
  type Table as TableNode,
} from './parse.ts'

/** A reply in Markdown; `streaming` while its text still grows. */
export function Markdown(props: { readonly text: string; readonly streaming?: boolean }) {
  const cache = useRef<BlockCache | null>(null)
  cache.current ??= new BlockCache()
  const blocks = cache.current.blocks(props.text, props.streaming === true)
  return (
    <View style={[styles.blocks, classes('wica-markdown')]}>
      {blocks.map((block, i) => (
        <Block key={i} root={block.root} />
      ))}
    </View>
  )
}

/** One block of a reply, drawn again only when its tree changes. */
const Block = memo(function Block(props: { readonly root: Root }) {
  const context: Context = { definitions: definitionsOf(props.root) }
  return <>{props.root.children.map((node, i) => renderBlock(node, context, i))}</>
})

type Context = { readonly definitions: ReadonlyMap<string, Definition> }

function definitionsOf(root: Root): Map<string, Definition> {
  const found = new Map<string, Definition>()
  const visit = (nodes: readonly RootContent[]) => {
    for (const node of nodes) {
      if (node.type === 'definition') found.set(node.identifier, node)
      else if ('children' in node) visit(node.children as RootContent[])
    }
  }
  visit(root.children)
  return found
}

function renderBlocks(nodes: readonly RootContent[], context: Context): ReactNode {
  return nodes.map((node, i) => renderBlock(node, context, i))
}

function renderBlock(node: RootContent, context: Context, key: number): ReactNode {
  switch (node.type) {
    case 'paragraph':
      return (
        <WebText key={key} role="paragraph" style={text.body}>
          {renderInlines(node.children, context)}
        </WebText>
      )
    case 'heading':
      return (
        <WebText
          key={key}
          role="heading"
          // A reply's headings sit under the page's own title.
          aria-level={Math.min(node.depth + 1, 6)}
          style={node.depth === 1 ? text.title : node.depth === 2 ? text.pageTitle : text.cue}
        >
          {renderInlines(node.children, context)}
        </WebText>
      )
    case 'blockquote':
      return (
        <WebView key={key} role="blockquote" style={styles.quote}>
          {renderBlocks(node.children, context)}
        </WebView>
      )
    case 'list':
      return <ListView key={key} list={node} context={context} />
    case 'code':
      return (
        <CodeBlock
          key={key}
          code={node.value}
          lang={node.lang ?? null}
          open={(node as OpenCode).data?.open === true}
        />
      )
    case 'math':
      return <MathView key={key} tex={node.value} display />
    case 'table':
      return <Table key={key} table={node} context={context} />
    case 'thematicBreak':
      return <WebView key={key} role="separator" style={styles.rule} />
    case 'html':
      return (
        <WebText key={key} role="paragraph" style={text.body}>
          {node.value}
        </WebText>
      )
    case 'footnoteDefinition':
      return (
        <View key={key} style={styles.item}>
          <WebText style={[text.body, styles.marker]}>{node.label ?? node.identifier}.</WebText>
          <View style={styles.itemBody}>{renderBlocks(node.children, context)}</View>
        </View>
      )
    case 'definition':
    case 'yaml':
      return null
    default:
      // Inline content met at the level of blocks, which a list item or a cell may hold.
      return (
        <WebText key={key} style={text.body}>
          {renderInline(node as PhrasingContent, context, 0)}
        </WebText>
      )
  }
}

function renderInlines(nodes: readonly PhrasingContent[], context: Context): ReactNode {
  return nodes.map((node, i) => renderInline(node, context, i))
}

function renderInline(node: PhrasingContent, context: Context, key: number): ReactNode {
  switch (node.type) {
    case 'text':
      return <Fragment key={key}>{node.value}</Fragment>
    case 'strong':
      return (
        <WebText key={key} role="strong" style={styles.strong}>
          {renderInlines(node.children, context)}
        </WebText>
      )
    case 'emphasis':
      return (
        <WebText key={key} role="emphasis" style={styles.emphasis}>
          {renderInlines(node.children, context)}
        </WebText>
      )
    case 'delete':
      return (
        <WebText key={key} role="deletion" style={styles.deleted}>
          {renderInlines(node.children, context)}
        </WebText>
      )
    case 'inlineCode':
      return (
        <WebText key={key} role="code" style={styles.inlineCode}>
          {node.value}
        </WebText>
      )
    case 'inlineMath':
      return <MathView key={key} tex={node.value} display={false} />
    case 'break':
      return <Fragment key={key}>{'\n'}</Fragment>
    case 'link':
      return (
        <LinkText key={key} url={node.url}>
          {renderInlines(node.children, context)}
        </LinkText>
      )
    case 'linkReference': {
      const definition = context.definitions.get(node.identifier)
      const children = renderInlines(node.children, context)
      return definition ? (
        <LinkText key={key} url={definition.url}>
          {children}
        </LinkText>
      ) : (
        <Fragment key={key}>{children}</Fragment>
      )
    }
    case 'image':
    case 'imageReference': {
      // An image of a reply shows as a link: loading it would tell its server who reads.
      const url = node.type === 'image' ? node.url : context.definitions.get(node.identifier)?.url
      const label = `Image: ${node.alt || 'no description'}`
      return url === undefined ? (
        <Fragment key={key}>{label}</Fragment>
      ) : (
        <LinkText key={key} url={url}>
          {label}
        </LinkText>
      )
    }
    case 'footnoteReference':
      return (
        <WebText key={key} style={styles.footnoteMark}>
          [{node.label ?? node.identifier}]
        </WebText>
      )
    case 'html':
      return <Fragment key={key}>{node.value}</Fragment>
  }
}

/** A link of a reply, which opens in a new tab; one to an address it may not open stays text. */
function LinkText(props: { readonly url: string; readonly children: ReactNode }) {
  const href = safeHref(props.url)
  if (href === null) return <>{props.children}</>
  return (
    <WebText
      role="link"
      href={href}
      hrefAttrs={{ target: '_blank', rel: 'noreferrer noopener' }}
      style={text.link}
    >
      {props.children}
    </WebText>
  )
}

function ListView(props: { readonly list: List; readonly context: Context }) {
  const { list } = props
  const start = list.start ?? 1
  return (
    <WebView role="list" style={list.spread ? styles.looseList : styles.list}>
      {list.children.map((item, i) => (
        <ListItemView
          key={i}
          item={item}
          marker={list.ordered ? `${start + i}.` : '•'}
          context={props.context}
        />
      ))}
    </WebView>
  )
}

function ListItemView(props: {
  readonly item: ListItem
  readonly marker: string
  readonly context: Context
}) {
  const { item } = props
  const task = typeof item.checked === 'boolean'
  return (
    <WebView role="listitem" style={styles.item}>
      {task ? (
        <WebText
          role="img"
          aria-label={item.checked ? 'Done' : 'Not done'}
          style={[text.body, styles.marker]}
        >
          {item.checked ? '■' : '□'}
        </WebText>
      ) : (
        <WebText aria-hidden style={[text.body, styles.marker]}>
          {props.marker}
        </WebText>
      )}
      <View style={[styles.itemBody, item.spread ? styles.looseItem : null]}>
        {renderBlocks(item.children, props.context)}
      </View>
    </WebView>
  )
}

/** Below this width per column, a table shows each row as a card instead of a grid. */
const NARROWEST_COLUMN = 120

/** Whether a table this wide, with these columns, shows each row as a card. */
export const tableStacks = (width: number | null, columns: number): boolean =>
  width !== null && width / Math.max(columns, 1) < NARROWEST_COLUMN

/**
 * A table as a grid whose cells wrap their text, or, when its columns would be too narrow, as one
 * card per row with each value under its column's name: the page only scrolls down.
 */
function Table(props: { readonly table: TableNode; readonly context: Context }) {
  const [width, setWidth] = useState<number | null>(null)
  const [head, ...body] = props.table.children
  if (head === undefined) return null
  const align = props.table.align ?? []
  const columns = head.children.length
  const stacked = tableStacks(width, columns)
  const cell = (row: number, column: number) =>
    renderInlines(props.table.children[row]?.children[column]?.children ?? [], props.context)
  return (
    <WebView
      role="table"
      style={styles.table}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      {stacked
        ? body.map((_, r) => (
            <WebView key={r} role="row" style={styles.card}>
              {head.children.map((__, c) => (
                <View key={c}>
                  <WebText role="rowheader" style={styles.cardLabel}>
                    {cell(0, c)}
                  </WebText>
                  <WebText role="cell" style={styles.cellText}>
                    {cell(r + 1, c)}
                  </WebText>
                </View>
              ))}
            </WebView>
          ))
        : props.table.children.map((row, r) => (
            <WebView key={r} role="row" style={[styles.row, r === 0 ? styles.headRow : null]}>
              {head.children.map((__, c) => (
                <WebView key={c} role={r === 0 ? 'columnheader' : 'cell'} style={styles.cell}>
                  <WebText
                    style={[
                      r === 0 ? styles.headText : styles.cellText,
                      { textAlign: align[c] ?? 'left' },
                    ]}
                  >
                    {cell(r, c)}
                  </WebText>
                </WebView>
              ))}
            </WebView>
          ))}
    </WebView>
  )
}

const inks: Record<Ink, string> = {
  ink: color.ink,
  'red-ink': color.redInk,
  'ink-muted': color.inkMuted,
}

/** Highlighted code already met, so a block drawn again shows its colours at once. */
const highlighted = new Map<string, CodeToken[][] | null>()

/**
 * A block of code, plain while its fence is still open, then coloured in the design system's inks
 * once it closes.
 */
function CodeBlock(props: {
  readonly code: string
  readonly lang: string | null
  readonly open: boolean
}) {
  const key = `${props.lang ?? ''}\n${props.code}`
  const [tokens, setTokens] = useState(() => highlighted.get(key) ?? null)
  useEffect(() => {
    if (props.open || props.lang === null) return
    const known = highlighted.get(key)
    if (known !== undefined) {
      setTokens(known)
      return
    }
    let current = true
    void highlight(props.code, props.lang).then((found) => {
      highlighted.set(key, found)
      if (current) setTokens(found)
    })
    return () => {
      current = false
    }
  }, [key, props.open, props.code, props.lang])
  const lines = props.open || props.lang === null ? null : tokens
  return (
    <View style={styles.codeBlock}>
      <WebText role="code" style={[text.ledger, styles.codeText]}>
        {lines === null
          ? props.code
          : lines.map((line, i) => (
              <Fragment key={i}>
                {i > 0 ? '\n' : null}
                {line.map((token, j) => (
                  <Text key={j} style={tokenStyle(token)}>
                    {token.content}
                  </Text>
                ))}
              </Fragment>
            ))}
      </WebText>
    </View>
  )
}

const tokenStyle = (token: CodeToken): TextStyle => ({
  color: inks[token.ink],
  ...(token.italic ? { fontStyle: 'italic' } : {}),
})

/**
 * A formula: set by KaTeX on the web, and its TeX source where there is no page to set it in, or
 * until KaTeX has loaded.
 */
function MathView(props: { readonly tex: string; readonly display: boolean }) {
  const ref = useRef<unknown>(null)
  const [markup, setMarkup] = useState<string | null>(null)
  useEffect(() => {
    if (Platform.OS !== 'web') return
    let current = true
    void loadKatex().then((katex) => {
      if (current) setMarkup(mathMarkup(katex, props.tex, props.display))
    })
    return () => {
      current = false
    }
  }, [props.tex, props.display])
  useEffect(() => {
    // On the web, React Native's components are elements of the page, which take the MathML.
    if (markup !== null && ref.current !== null)
      return setFittingMath(ref.current as HTMLElement, markup, props.display)
  }, [markup, props.display])
  if (markup === null)
    return props.display ? (
      <View style={styles.displayMath}>
        <WebText role="code" style={text.ledger}>
          {props.tex}
        </WebText>
      </View>
    ) : (
      <WebText role="code" style={styles.inlineCode}>
        {props.tex}
      </WebText>
    )
  return props.display ? (
    <View key="set" ref={ref as never} style={styles.displayMath} />
  ) : (
    <Text key="set" ref={ref as never} />
  )
}

const styles = StyleSheet.create({
  blocks: { gap: space[3] },
  strong: { fontWeight: '700' },
  emphasis: { fontStyle: 'italic' },
  deleted: { textDecorationLine: 'line-through' },
  inlineCode: {
    fontFamily: text.ledger.fontFamily,
    fontSize: 16,
    backgroundColor: color.paperRaised,
    paddingHorizontal: 3,
  },
  footnoteMark: { fontSize: 14, lineHeight: 18, color: color.inkMuted },
  quote: {
    gap: space[3],
    borderLeftWidth: 3,
    borderColor: color.ink,
    paddingLeft: space[4],
  },
  rule: { height: 1, backgroundColor: color.lineStrong, marginVertical: space[2] },
  list: { gap: space[1] },
  looseList: { gap: space[3] },
  item: { flexDirection: 'row', gap: space[2] },
  marker: { minWidth: 20, flexShrink: 0 },
  itemBody: { flex: 1, minWidth: 0, gap: space[1] },
  looseItem: { gap: space[3] },
  table: { borderTopWidth: 1, borderColor: color.lineStrong },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderColor: color.line },
  headRow: { borderColor: color.lineStrong },
  cell: { flex: 1, flexBasis: 0, minWidth: 0, paddingVertical: space[2], paddingRight: space[3] },
  headText: { ...text.cue, fontSize: 16, lineHeight: 22, wordBreak: 'break-word' } as TextStyle,
  cellText: { ...text.body, fontSize: 16, lineHeight: 24, wordBreak: 'break-word' } as TextStyle,
  card: { gap: space[2], paddingVertical: space[3], borderBottomWidth: 1, borderColor: color.line },
  cardLabel: { ...text.cue, fontSize: 15, lineHeight: 20 },
  codeBlock: {
    backgroundColor: color.paperRaised,
    borderWidth: 1,
    borderColor: color.line,
    paddingVertical: space[3],
    paddingHorizontal: space[4],
  },
  // Long lines wrap: the page scrolls only down.
  codeText: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } as TextStyle,
  displayMath: { alignItems: 'center', paddingVertical: space[2] },
})
