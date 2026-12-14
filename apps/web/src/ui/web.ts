// What React Native for Web does beyond React Native's types: a text that is a link, a heading's
// level, the `data-*` attributes, the roles it turns into the page's own elements, and the design system's classes on a
// React Native component. On iOS and Android these props have no effect.

import type { ComponentType, Ref } from 'react'
import {
  Text,
  type TextProps,
  type TextStyle,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native'

/** The roles React Native for Web renders as the matching element of the page. */
type WebRole =
  | NonNullable<TextProps['role']>
  | 'paragraph'
  | 'code'
  | 'strong'
  | 'emphasis'
  | 'deletion'
  | 'blockquote'
  | 'label'
  | 'search'
  | 'listbox'
  | 'option'

type WebProps = {
  readonly role?: WebRole
  /** The level of a `heading`, from 1 to 6. */
  readonly 'aria-level'?: number
  readonly 'aria-current'?: 'page' | 'step' | boolean
  /** Attributes `data-*` of the element, such as `{ explain: 'rail' }` for `data-explain`. */
  readonly dataSet?: Readonly<Record<string, string>>
}

export type WebTextProps = Omit<TextProps, 'role'> &
  WebProps & {
    /** Makes the text a link to this address. */
    readonly href?: string
    readonly hrefAttrs?: { readonly target?: '_blank'; readonly rel?: string }
  }

export type WebViewProps = Omit<ViewProps, 'role'> &
  WebProps & {
    /** The element of the page, on the web. */
    readonly ref?: Ref<unknown>
  }

export const WebText = Text as unknown as ComponentType<WebTextProps>
export const WebView = View as unknown as ComponentType<WebViewProps>

/**
 * A style that gives a React Native component classes of the design system's stylesheet, such as
 * the look of a button for a link.
 */
export const classes = (names: string): TextStyle & ViewStyle =>
  ({ $$css: true, _: names }) as unknown as TextStyle & ViewStyle
