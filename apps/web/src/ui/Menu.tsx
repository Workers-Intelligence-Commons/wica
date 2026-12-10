// The menu behind the three dots: what a card or a room offers besides its one action, in words,
// so that nothing useful only sometimes stays a bare icon (the wica-interface skill, "Shown or
// hidden"). Each choice is a row of at least 44 pixels; a choice that destroys stands last, apart,
// in red-ink. The menu takes either the rows it lists or the rows it draws itself, such as a
// rename that becomes a field in its place.

import type { ReactNode } from 'react'
import { Pressable } from 'react-native'
import { Popover } from './Popover.tsx'
import { IconButton, type TipSide } from './IconButton.tsx'
import { classes, WebText, WebView } from './web.ts'

/** One choice of a menu. */
export type MenuItem = {
  readonly label: string
  /** Destroys something: it is set in red-ink and stands after a rule, apart from the others. */
  readonly danger?: boolean
  readonly onPress: () => void
}

/** The rows of a menu, which a menu draws itself when they are not plain choices. */
export function MenuRows(props: { readonly children: ReactNode }) {
  return <WebView style={classes('wica-menu')}>{props.children}</WebView>
}

/** The rule that sets a destructive choice apart from the others. */
export function MenuRule() {
  return <WebView style={classes('wica-menu-rule')} aria-hidden />
}

/** One plain choice, as a row of words. */
export function MenuRow(props: {
  readonly label: string
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly onPress: () => void
}) {
  return (
    <Pressable
      role="button"
      disabled={props.disabled}
      onPress={props.onPress}
      style={classes(`wica-menu-item wic-focus${props.danger ? ' wica-menu-danger' : ''}`)}
    >
      <WebText>{props.label}</WebText>
    </Pressable>
  )
}

export function Menu(props: {
  /** The words of the button and of the menu, such as "More for Garden". */
  readonly label: string
  readonly tip?: TipSide
  /** The choices, or the rows themselves when they are not plain choices. */
  readonly items?: readonly MenuItem[]
  readonly children?: (close: () => void) => ReactNode
}) {
  const items = props.items ?? []
  if (props.children === undefined && items.length === 0) return null
  return (
    <Popover
      label={props.label}
      side="below-end"
      trigger={(open, toggle) => (
        <IconButton
          icon="dots-three"
          tip={props.tip ?? 'left'}
          label={props.label}
          expanded={open}
          onPress={toggle}
        />
      )}
    >
      {(close) => (
        <MenuRows>
          {props.children !== undefined
            ? props.children(close)
            : items.map((item) => (
                <MenuRow
                  key={item.label}
                  {...(item.danger === true ? { danger: true } : {})}
                  label={item.label}
                  onPress={() => {
                    close()
                    item.onPress()
                  }}
                />
              ))}
        </MenuRows>
      )}
    </Popover>
  )
}
