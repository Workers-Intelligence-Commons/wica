// The design system's IconButton and IconLink with Wica's own needs: the icon by its name in
// wic-icons, what the house crab says it is (`explain`), the marks that give the focus back to the
// button that opened a room's back room or search, and links that move inside the interface
// without loading the page again.

import {
  IconButton as Button,
  IconLink as Link,
  type TipSide,
} from '@workers-intelligence-commons/components'
import { Icon, type IconName, type IconSize } from '@workers-intelligence-commons/icons'
import type { MouseEvent } from 'react'
import type { ExplanationKey } from '../explain/explanations.ts'
import { navigate, pathOf, type Route } from '../navigation.ts'

export type { TipSide }

type Common = {
  readonly icon: IconName
  /** The words of the tooltip and of the accessible name. */
  readonly label: string
  readonly size?: IconSize
  /** A number set beside the icon, such as how many calls of one kind a reply made. */
  readonly count?: number
  /** A word shown beside the icon, for the rare button whose word is useful on most visits. */
  readonly word?: string
  readonly tip?: TipSide
  /** Extra classes of Wica's stylesheet, such as the look of the current place. */
  readonly look?: string
  /** What the house crab says this is, when the person asks (see `explanations.ts`). */
  readonly explain?: ExplanationKey
}

/** The `data-*` attributes of a `dataSet`, as React DOM takes them: `backRoom` is `data-back-room`. */
const dataAttributes = (dataSet: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(dataSet).map(([key, value]) => [
      `data-${key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}`,
      value,
    ]),
  )

const common = (props: Common) => ({
  icon: <Icon name={props.icon} size={props.size ?? 20} />,
  label: props.label,
  tip: props.tip ?? 'up',
  count: props.count,
  word: props.word,
  className: props.look,
})

export function IconButton(
  props: Common & {
    readonly onPress: () => void
    readonly disabled?: boolean
    /** For a button that opens or folds something. */
    readonly expanded?: boolean
    /** For a tab of a tab list. */
    readonly selected?: boolean
    readonly role?: 'button' | 'tab'
    /** The id of what the button opens, when it is on the page. */
    readonly controls?: string | undefined
    /** Marks the button that opens a room's back room, which gets the focus back when it closes. */
    readonly backRoom?: boolean
    /** For a button that stays on or off, such as asking what things are. */
    readonly pressed?: boolean
    /** Attributes `data-*` of the button. */
    readonly dataSet?: Readonly<Record<string, string>>
    /** Marks the button that opens a room's search, which gets the focus back when it closes. */
    readonly find?: boolean
  },
) {
  const data = dataAttributes({
    ...props.dataSet,
    ...(props.backRoom ? { backRoom: '' } : {}),
    ...(props.find ? { find: '' } : {}),
    ...(props.explain ? { explain: props.explain } : {}),
  })
  return (
    <Button
      {...common(props)}
      {...data}
      role={props.role ?? 'button'}
      aria-expanded={props.expanded}
      aria-selected={props.selected}
      aria-controls={props.controls}
      aria-pressed={props.pressed}
      disabled={props.disabled === true}
      on={props.selected === true || props.expanded === true || props.pressed === true}
      onClick={props.onPress}
    />
  )
}

/** An icon that leads to a page of the interface, without loading the page again. */
export function IconLink(props: Common & { readonly to: Route; readonly current?: boolean }) {
  return (
    <Link
      {...common(props)}
      {...(props.explain ? { 'data-explain': props.explain } : {})}
      href={pathOf(props.to)}
      aria-current={props.current ? 'page' : undefined}
      on={props.current === true}
      onClick={(event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        navigate(props.to)
      }}
    />
  )
}
