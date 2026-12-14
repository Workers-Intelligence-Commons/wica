// The pieces every screen is made of, in React Native components with the design system's tokens:
// headings and paragraphs, the failure of an action, rows of a list, and the frame of a page.

import { Mark } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { createContext, type ReactNode, useContext } from 'react'
import {
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  View,
} from 'react-native'
import { color, space, text } from './theme.ts'
import { classes, WebText, WebView } from './web.ts'

type TextChildren = { readonly children?: ReactNode; readonly style?: StyleProp<TextStyle> }

/**
 * How many levels the headings inside rise in the page's outline, without changing their look:
 * one when the heading above them is gone, such as a settings section shown alone on a phone,
 * whose title is then the page's own, so that headings never skip a level.
 */
export const HeadingRise = createContext(0)

export function Heading(props: TextChildren & { readonly level?: 1 | 2 | 3 }) {
  const level = props.level ?? 1
  const rise = useContext(HeadingRise)
  return (
    <WebText
      role="heading"
      aria-level={Math.max(1, level - rise)}
      style={[level === 1 ? text.heading : level === 2 ? text.title : text.pageTitle, props.style]}
    >
      {props.children}
    </WebText>
  )
}

export function P(props: TextChildren) {
  return (
    <WebText role="paragraph" style={[text.body, props.style]}>
      {props.children}
    </WebText>
  )
}

/** A short label in italics, such as who started an agent. */
export function Aside(props: TextChildren) {
  return <WebText style={[text.aside, props.style]}>{props.children}</WebText>
}

/**
 * A sentence that explains, such as a field's hint or what a list holds: the plain reading face,
 * because the italic aside is for a few words at most (vendor/wic-design-system/README.md).
 */
export function Help(props: TextChildren) {
  return (
    <WebText role="paragraph" style={[text.help, props.style]}>
      {props.children}
    </WebText>
  )
}

/** A value to read exactly: a name, a path, a rule. */
export function Ledger(props: TextChildren) {
  return (
    <WebText role="code" style={[text.ledger, props.style]}>
      {props.children}
    </WebText>
  )
}

/** What the page says when there is nothing to list: a sentence, in the plain reading face. */
export function Empty(props: TextChildren) {
  return (
    <WebText role="paragraph" style={[text.help, props.style]}>
      {props.children}
    </WebText>
  )
}

/** The failure of an action, in a place kept for it so the page does not jump when it appears. */
export function Failure(props: { readonly children?: ReactNode }) {
  return (
    <WebText role="alert" style={text.failure}>
      {props.children}
    </WebText>
  )
}

/** Text split into paragraphs at its blank lines. */
export function Paragraphs(props: { readonly text: string }) {
  return (
    <View style={styles.paragraphs}>
      {props.text.split(/\n{2,}/u).map((paragraph, i) => (
        <P key={i}>{paragraph}</P>
      ))}
    </View>
  )
}

/** Pieces side by side, wrapping on a narrow screen. */
export function Row(props: { readonly children?: ReactNode; readonly gap?: number }) {
  return <View style={[styles.row, { gap: props.gap ?? space[3] }]}>{props.children}</View>
}

/** Pieces one under the other. */
export function Stack(props: { readonly children?: ReactNode; readonly gap?: number }) {
  return <View style={{ gap: props.gap ?? space[4] }}>{props.children}</View>
}

/** A list of things, one row each, such as secrets or machines. */
export function Rows(props: { readonly children?: ReactNode }) {
  return <WebView role="list">{props.children}</WebView>
}

export function RowItem(props: {
  readonly children?: ReactNode
  /** Something a page can find the row by, such as the provider it names. */
  readonly named?: string
}) {
  return (
    <WebView
      role="listitem"
      style={styles.rowItem}
      {...(props.named === undefined ? {} : { dataSet: { named: props.named } })}
    >
      {props.children}
    </WebView>
  )
}

/** What pushes the rest of a row to its end. */
export function Spacer() {
  return <View style={styles.spacer} />
}

/** A page beside the agents: a bar with its title, then its content. */
export function Page(props: { readonly children?: ReactNode }) {
  return <WebView style={styles.page}>{props.children}</WebView>
}

export function TopBar(props: { readonly title: string; readonly children?: ReactNode }) {
  return (
    <WebView role="banner" style={styles.topBar}>
      <WebText role="heading" aria-level={1} numberOfLines={1} style={text.pageTitle}>
        {props.title}
      </WebText>
      {props.children}
    </WebView>
  )
}

/** The content of a page, in a column of reading width that scrolls. */
export function PageBody(props: { readonly children?: ReactNode }) {
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.body}>
      <View style={styles.column}>{props.children}</View>
    </ScrollView>
  )
}

/** A page of its own, without the agents beside it: signing in, the texts to accept. */
export function Standalone(props: { readonly children?: ReactNode }) {
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.standalone}>
      <WebView role="main" style={styles.standaloneColumn}>
        {props.children}
      </WebView>
    </ScrollView>
  )
}

/**
 * A choice among a handful of options, each a button that shows whether it is the chosen one: the
 * React Native form of the design system's `Select`.
 */
export function Choice<V extends string>(props: {
  readonly label: string
  readonly hint?: string | undefined
  readonly options: readonly { readonly value: V; readonly label: string }[]
  readonly value: V | null
  readonly onChange: (value: V) => void
  readonly disabled?: boolean
  /** Leaves the label to screen readers, where the place already says what is chosen. */
  readonly labelHidden?: boolean
}) {
  return (
    <View style={styles.choice}>
      {props.labelHidden ? null : <WebText style={text.cue}>{props.label}</WebText>}
      {props.hint ? <Help>{props.hint}</Help> : null}
      <WebView role="radiogroup" aria-label={props.label} style={[styles.row, { gap: space[2] }]}>
        {props.options.map((option) => {
          const chosen = option.value === props.value
          return (
            <Pressable
              key={option.value}
              role="radio"
              aria-checked={chosen}
              disabled={props.disabled === true}
              onPress={() => props.onChange(option.value)}
              style={classes(chosen ? 'wica-chip wica-chip-on wic-focus' : 'wica-chip wic-focus')}
            >
              <WebText style={classes('wica-chip-text')}>
                {chosen ? <WebText aria-hidden>■ </WebText> : null}
                {option.label}
              </WebText>
            </Pressable>
          )
        })}
      </WebView>
    </View>
  )
}

/** One answer among several, as a wide button with an optional line under its label. */
export function OptionButton(props: {
  readonly label: string
  readonly description?: string | undefined
  readonly disabled?: boolean
  readonly onPress: () => void
}) {
  return (
    <Pressable
      role="button"
      disabled={props.disabled === true}
      onPress={props.onPress}
      style={classes('wica-option wic-focus')}
    >
      <WebView style={classes('wica-option-words')}>
        <WebText style={classes('wica-option-label')}>{props.label}</WebText>
        {props.description ? (
          <WebText style={classes('wica-option-text')}>{props.description}</WebText>
        ) : null}
      </WebView>
      <Icon name="caret-right" size={20} />
    </Pressable>
  )
}

/**
 * Sends a field's form on Enter, as a form of the page would: the screens hold no form element,
 * so each field that ends a form takes these props.
 */
export const submitOnEnter = (submit: () => void) => ({
  onKeyDown: (event: { key: string; preventDefault(): void }) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    submit()
  },
})

export const styles = StyleSheet.create({
  fill: { flex: 1 },
  paragraphs: { gap: space[3] },
  // A row inside another row shrinks to the room left and wraps its pieces: React Native's views
  // do not shrink unless told, so a long one would run past the screen's edge.
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '100%',
  },
  rowItem: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    rowGap: space[2],
    columnGap: space[3],
    paddingVertical: space[3],
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  spacer: { flexGrow: 1 },
  page: { flex: 1, minHeight: 0 },
  topBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[3],
    minHeight: 56,
    alignContent: 'center',
    paddingVertical: space[2],
    paddingHorizontal: space[4],
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  body: { paddingVertical: space[8], paddingHorizontal: space[4], alignItems: 'center' },
  column: { width: '100%', maxWidth: 760, gap: space[4] },
  standalone: { paddingVertical: space[12], paddingHorizontal: space[4], alignItems: 'center' },
  standaloneColumn: { width: '100%', maxWidth: 480, gap: space[4] },
  choice: { gap: space[2], flexShrink: 1, minWidth: 0, maxWidth: '100%' },
})

/** Wica's mark, drawn by the design system's `Mark` component. */
export function WicaMark(props: { readonly height: number }) {
  return <Mark name="wica" height={props.height} label="Wica" />
}
