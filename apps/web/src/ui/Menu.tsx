// The design system's Menu, behind wic-icons' three dots, with Wica's `onPress` for a choice. A
// choice that destroys stands last, after a rule, in red-ink; a menu that draws its own rows, such
// as a rename that becomes a field in its place, sets that rule itself with `MenuRule`.

import {
  Menu as Base,
  MenuRow as Row,
  type TipSide,
} from '@workers-intelligence-commons/components'
import { Icon, type IconName } from '@workers-intelligence-commons/icons'
import type { ReactNode } from 'react'
import { type ExplanationKey, explains } from '../explain/explanations.ts'
import { WebView } from './web.ts'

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
  /** Before the words; in one menu every row has one, or none, so that the words line up. */
  readonly icon?: IconName
  readonly danger?: boolean
  readonly disabled?: boolean
  /** The one in use, in a menu that picks one among several; the menu opens on it. */
  readonly current?: boolean
  /** Opens other rows in the place of these ones. */
  readonly opens?: boolean
  readonly onPress: () => void
}) {
  return (
    <Row
      danger={props.danger}
      disabled={props.disabled}
      aria-current={props.current === true ? true : undefined}
      onClick={props.onPress}
    >
      {props.icon === undefined ? null : <Icon name={props.icon} size={16} />}
      {props.label}
      {props.opens === true ? <Icon name="caret-right" size={16} /> : null}
    </Row>
  )
}

export function Menu(props: {
  /** The words of the button and of the menu, such as "More for Garden". */
  readonly label: string
  readonly tip?: TipSide
  /** What the house crab says the menu is, when the person asks (see `explanations.ts`). */
  readonly explain?: ExplanationKey
  /** The choices, or the rows themselves when they are not plain choices. */
  readonly items?: readonly MenuItem[]
  readonly children?: (close: () => void) => ReactNode
}) {
  const menu = (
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
  return props.explain === undefined ? menu : <WebView {...explains(props.explain)}>{menu}</WebView>
}
