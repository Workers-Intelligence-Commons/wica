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
  /** Draws the link as a button of the design system. */
  readonly button?: ButtonLook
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
      style={[
        props.button
          ? classes(`wic-btn wic-focus wic-btn-${props.button}`)
          : props.classNames
            ? classes(props.classNames)
            : text.link,
        props.style,
      ]}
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
  readonly button?: ButtonLook
}) {
  return (
    <WebText
      role="link"
      href={props.href}
      {...(props.newTab ? { hrefAttrs: { target: '_blank' as const, rel: 'noreferrer' } } : {})}
      style={props.button ? classes(`wic-btn wic-focus wic-btn-${props.button}`) : text.link}
    >
      {props.children}
    </WebText>
  )
}
