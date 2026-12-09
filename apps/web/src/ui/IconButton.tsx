// An icon alone, as a button or a link, with its words in a tooltip and in its accessible name
// (the wica-interface skill, "Shown or hidden"): the tooltip shows on hover and on keyboard focus,
// and the click target keeps 44 by 44 pixels. The icon comes from wic-icons and takes the ink of
// the text around it.

import { Icon, type IconName, type IconSize } from '@workers-intelligence-commons/icons'
import { Pressable } from 'react-native'
import type { ExplanationKey } from '../explain/explanations.ts'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { classes, WebText } from './web.ts'

/** The side of the button the tooltip opens on. */
export type TipSide = 'up' | 'down' | 'left' | 'right'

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

const lookOf = (props: Common, extra = '') =>
  classes(
    ['wica-ib', 'wic-focus', `wica-tip-${props.tip ?? 'up'}`, props.look ?? '', extra]
      .filter(Boolean)
      .join(' '),
  )

function Inside(props: Common) {
  return (
    <>
      <Icon name={props.icon} size={props.size ?? 20} />
      {props.word === undefined ? null : (
        <WebText style={classes('wica-ib-word')}>{props.word}</WebText>
      )}
      {props.count === undefined ? null : (
        <WebText style={classes('wica-ib-count')} aria-hidden>
          {props.count}
        </WebText>
      )}
      {/* The accessible name already says it: the tooltip is for the eyes. */}
      <WebText style={classes('wica-tip')} aria-hidden>
        {props.label}
      </WebText>
    </>
  )
}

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
  const dataSet = {
    ...props.dataSet,
    ...(props.backRoom ? { backRoom: '' } : {}),
    ...(props.find ? { find: '' } : {}),
    ...(props.explain ? { explain: props.explain } : {}),
  }
  return (
    <Pressable
      role={props.role ?? 'button'}
      aria-label={props.label}
      {...(props.expanded === undefined ? {} : { 'aria-expanded': props.expanded })}
      {...(props.selected === undefined ? {} : { 'aria-selected': props.selected })}
      {...(props.controls === undefined ? {} : { 'aria-controls': props.controls })}
      {...(props.pressed === undefined ? {} : { 'aria-pressed': props.pressed })}
      {...(Object.keys(dataSet).length > 0 ? { dataSet } : {})}
      disabled={props.disabled === true}
      aria-disabled={props.disabled === true}
      onPress={props.onPress}
      style={lookOf(props, props.selected || props.expanded || props.pressed ? 'wica-ib-on' : '')}
    >
      <Inside {...props} />
    </Pressable>
  )
}

/** An icon that leads to a page of the interface, without loading the page again. */
export function IconLink(props: Common & { readonly to: Route; readonly current?: boolean }) {
  return (
    <WebText
      role="link"
      href={pathOf(props.to)}
      aria-label={props.label}
      {...(props.current ? { 'aria-current': 'page' as const } : {})}
      {...(props.explain ? { dataSet: { explain: props.explain } } : {})}
      style={lookOf(props, props.current ? 'wica-ib-on' : '')}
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
      <Inside {...props} />
    </WebText>
  )
}
