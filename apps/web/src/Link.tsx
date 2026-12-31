import type { Calm, WordsBetween } from '@workers-intelligence-commons/components'
import type { ReactNode } from 'react'
import type { StyleProp, TextStyle } from 'react-native'
import { navigate, pathOf, type Route } from './navigation.ts'
import { classes, WebText } from './ui/web.ts'
import { text } from './ui/theme.ts'

type ButtonLook = 'primary' | 'ink' | 'quiet'

/**
 * A link to a page of the interface, which changes the page without loading it again. A click
 * with a modifier key keeps the browser's own behavior, such as opening a new tab.
 */
export function Link(props: {
  readonly to: Route
  readonly children?: ReactNode
  /** Classes of the design system's stylesheet, for a link a component of it draws. */
  readonly classNames?: string
  readonly current?: boolean
  readonly label?: string
  readonly style?: StyleProp<TextStyle>
}) {
  return (
    <WebText
      role="link"
      href={pathOf(props.to)}
      {...(props.current ? { 'aria-current': 'page' as const } : {})}
      {...(props.label ? { 'aria-label': props.label } : {})}
      style={[props.classNames ? classes(props.classNames) : text.link, props.style]}
      onPress={(event) => {
        const click = event as unknown as {
          metaKey?: boolean
          ctrlKey?: boolean
          shiftKey?: boolean
          preventDefault(): void
        }
        if (click.metaKey || click.ctrlKey || click.shiftKey) return
        click.preventDefault()
        navigate(props.to)
      }}
    >
      {props.children}
    </WebText>
  )
}

/** A link to an address outside the interface, such as a file or a server's page. */
export function OutLink(props: {
  readonly href: string
  readonly children?: ReactNode
  readonly newTab?: boolean
  /** It stands on a line of its own rather than in a sentence: the size of a click target. */
  readonly alone?: boolean
}) {
  return (
    <WebText
      role="link"
      href={props.href}
      {...(props.newTab ? { hrefAttrs: { target: '_blank' as const, rel: 'noreferrer' } } : {})}
      style={props.alone ? classes('wica-link-alone wic-focus') : text.link}
    >
      {props.children}
    </WebText>
  )
}

/** The design system's rules on a button's words, held by the type (README, Button). */
type ButtonWords<L extends string> = WordsBetween<L, 1, 4, 'Button: one to four words'> &
  Calm<L, 'Button: no exclamation mark'>

/** A link drawn as a button of the design system, to a page of the interface. */
export function LinkButton<const L extends string>(
  props: { readonly to: Route; readonly look: ButtonLook; readonly label: L } & ButtonWords<L>,
) {
  return (
    <Link to={props.to} classNames={`wic-btn wic-focus wic-btn-${props.look}`}>
      {props.label}
    </Link>
  )
}

/** A link drawn as a button of the design system, to an address outside the interface. */
export function OutButton<const L extends string>(
  props: {
    readonly href: string
    readonly look: ButtonLook
    readonly label: L
    readonly newTab?: boolean
  } & ButtonWords<L>,
) {
  return (
    <WebText
      role="link"
      href={props.href}
      {...(props.newTab ? { hrefAttrs: { target: '_blank' as const, rel: 'noreferrer' } } : {})}
      style={classes(`wic-btn wic-focus wic-btn-${props.look}`)}
    >
      {props.label}
    </WebText>
  )
}
