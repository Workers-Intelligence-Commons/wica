// The design system's Menu, behind wic-icons' three dots, with Wica's `onPress` for a choice. A
// choice that destroys stands last, after a rule, in red-ink; a menu that draws its own rows, such
// as a rename that becomes a field in its place, sets that rule itself with `MenuRule`.

import {
  Menu as Base,
  MenuRow as Row,
  type TipSide,
} from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import type { ReactNode } from 'react'

export { MenuRows, MenuRule } from '@workers-intelligence-commons/components'

/** One choice of a menu. */
export type MenuItem = {
  readonly label: string
  /** Destroys something: it is set in red-ink and stands after a rule, apart from the others. */
  readonly danger?: boolean
  readonly onPress: () => void
}

/** One plain choice, as a row of words. */
export function MenuRow(props: {
  readonly label: string
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly onPress: () => void
}) {
  return (
    <Row danger={props.danger} disabled={props.disabled} onClick={props.onPress}>
      {props.label}
    </Row>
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
  return (
    <Base
      label={props.label}
      icon={<Icon name="dots-three" size={20} />}
      tip={props.tip ?? 'left'}
      items={(props.items ?? []).map((item) => ({
        label: item.label,
        ...(item.danger === true ? { danger: true } : {}),
        onSelect: item.onPress,
      }))}
      {...(props.children === undefined ? {} : { children: props.children })}
    />
  )
}
