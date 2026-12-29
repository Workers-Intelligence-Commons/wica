// What every section of the settings shares: how it loads, how a failure reads, how a removal
// asks first, and who a section acts for.

import type {
  ClientFailure,
  ClientResult,
  OwnerView,
  RoleName,
} from '@workers-intelligence-commons/wica-client'
import type { Resource } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Dialog,
  Skeleton,
  type WordsBetween,
} from '@workers-intelligence-commons/components'
import { type ReactNode, type RefObject, useCallback, useState } from 'react'
import { Icon } from '@workers-intelligence-commons/icons'
import { Pressable, StyleSheet, View } from 'react-native'
import { say, useWords } from '../language/i18n.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { describe } from '../failures.ts'
import { Failure, P, Row, Unread } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { basePath } from '../navigation.ts'

/** Who a section of Models, Connectors or Skills acts for. */
export type Scope =
  | { readonly kind: 'person' }
  | {
      readonly kind: 'organization'
      readonly id: string
      readonly name: string
      /** What the person may do there: an administrator of this Wica counts as an owner. */
      readonly role: RoleName
    }
  | { readonly kind: 'instance' }

/** The owner Wica records for what an organization or this Wica adds; the person's is the default. */
export const ownerOf = (scope: Exclude<Scope, { kind: 'person' }>): OwnerView =>
  scope.kind === 'organization' ? { kind: 'organization', id: scope.id } : scope

/** Whether a resource belongs to the scope. */
export const ownedBy = (owner: OwnerView, scope: Scope) =>
  scope.kind === 'organization'
    ? owner.kind === 'organization' && owner.id === scope.id
    : owner.kind === scope.kind

/** The page goes back to sign-in, saying why, when the session ended during the visit. */
export const SESSION_ENDED = 'SessionEnded'

/**
 * What the person reads when something failed. A session that ended sends the page back to
 * sign-in; a right lost during the visit names who to ask.
 */
export function failureText(failure: ClientFailure, organization?: string): string {
  switch (failure._tag) {
    case 'Unauthenticated':
      if (typeof location !== 'undefined')
        location.assign(`${basePath()}/sign-in?error=${SESSION_ENDED}`)
      return say('settings:sessionEnded')
    case 'StorageUnavailable':
      return say('settings:notNow')
    case 'Forbidden':
      return organization === undefined
        ? describe(failure)
        : say('settings:noLonger', { organization })
    default:
      return describe(failure)
  }
}

/** A section's content once it loaded, its placeholder before, and its failure. */
export function Loaded<A>(props: {
  readonly resource: Resource<A>
  readonly label: string
  readonly organization?: string
  readonly children: (value: A) => ReactNode
}) {
  const { resource } = props
  if (resource.state === 'loading') return <Skeleton lines={3} label={props.label} />
  if (resource.state === 'failed')
    return (
      <Unread onRetry={resource.reload}>{failureText(resource.failure, props.organization)}</Unread>
    )
  return <>{props.children(resource.value)}</>
}

/**
 * Runs the changes of a section one at a time, and holds the text of the last failure. `run`
 * answers whether the change succeeded, after reading the section again when it did.
 */
export function useChanges(reload?: () => Promise<void>, organization?: string) {
  const [now, setNow] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const run = useCallback(
    async <A,>(
      work: () => ClientResult<A>,
      text: (failure: ClientFailure) => string | null = () => null,
      /** Which of the section's controls asked for it, where it has several (see `on`). */
      key = '',
    ): Promise<A | null> => {
      setNow(key)
      setFailure(null)
      const done = await work()
      if (!done.ok) {
        setNow(null)
        setFailure(text(done.failure) ?? failureText(done.failure, organization))
        return null
      }
      // It stays at work until the section shows the change.
      await reload?.()
      setNow(null)
      return done.value
    },
    [reload, organization],
  )
  return { busy: now !== null, on: (key: string) => now === key, failure, setFailure, run }
}

/**
 * A part of a section that only some people need, folded under its title until the person opens
 * it (the wica-interface skill, "Technical settings"), such as "Advanced" at the end of a section.
 */
export function Fold(props: {
  readonly title: string
  readonly children: ReactNode
  readonly open?: boolean
  /** More words on the paragraph above, which the fold continues without a rule between them. */
  readonly more?: boolean
}) {
  const [open, setOpen] = useState(props.open === true)
  return (
    <View style={props.more ? styles.more : styles.fold}>
      <Pressable
        role="button"
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={classes('wica-fold wic-focus')}
      >
        <Icon name={open ? 'caret-down' : 'caret-right'} size={16} />
        <WebText style={classes('wica-fold-title')}>{props.title}</WebText>
      </Pressable>
      {open ? <View style={styles.foldBody}>{props.children}</View> : null}
    </View>
  )
}

/** The description that opens a section. */
export function Description(props: { readonly children?: ReactNode }) {
  return <P>{props.children}</P>
}

/** A button that removes something, drawn in red. */
export function DangerButton<const L extends string>(
  props: {
    readonly label: L
    readonly busy?: boolean | undefined
    readonly onClick: () => void
  } & WordsBetween<L, 1, 4, 'Button: one to four words'>,
) {
  return (
    <Button
      variant="primary"
      className="wica-btn-danger"
      busy={props.busy}
      onClick={props.onClick}
      label={props.label}
    />
  )
}

/**
 * Asks before something is removed: the question, the button that removes in red, and "Cancel".
 * `confirm` answers whether it succeeded; the window stays open on a failure, which it shows.
 */
export function Confirm(props: {
  readonly open: boolean
  readonly title: string
  readonly question: string
  readonly action?: string
  readonly busy?: boolean
  readonly failure?: string | null
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const t = useWords()
  return (
    <Dialog
      open={props.open}
      onClose={props.onCancel}
      title={props.title}
      closeLabel={t('common:close')}
    >
      <View style={styles.dialog}>
        <P>{props.question}</P>
        <Failure>{props.failure ?? null}</Failure>
        <Row gap={space[2]}>
          <DangerButton
            busy={props.busy}
            onClick={props.onConfirm}
            label={props.action ?? t('settings:remove')}
          />
          <Button variant="quiet" onClick={props.onCancel} label={t('common:cancel')} />
        </Row>
      </View>
    </Dialog>
  )
}

/**
 * A removal that asks first: `ask` opens the window for one thing, and the window removes it with
 * `remove`, then closes.
 */
export function useConfirm<T>(
  remove: (thing: T) => ClientResult<unknown>,
  reload?: () => Promise<void>,
  organization?: string,
  /** The text of a failure this removal says in its own words, `null` for the usual one. */
  text?: (failure: ClientFailure, thing: T) => string | null,
) {
  // Whether something is asked is kept apart from what is asked, which may be nothing at all, as
  // when the person leaves the one organization the page is about.
  const [asking, setAsking] = useState<{ readonly thing: T } | null>(null)
  const changes = useChanges(reload, organization)
  const confirm = async () => {
    if (asking === null) return
    const { thing } = asking
    const done = await changes.run(
      () => remove(thing),
      (failure) => text?.(failure, thing) ?? null,
    )
    if (done !== null) setAsking(null)
  }
  return {
    asked: asking?.thing ?? null,
    ask: (thing: T) => {
      changes.setFailure(null)
      setAsking({ thing })
    },
    props: {
      open: asking !== null,
      busy: changes.busy,
      failure: changes.failure,
      onConfirm: () => void confirm(),
      onCancel: () => setAsking(null),
    },
  }
}

/** A box around a form, set apart from the list above it. */
export function Panel(props: {
  readonly children?: ReactNode
  readonly label?: string
  /** The box itself, such as for `useFocusFirstField` on a form a button opens in its place. */
  readonly box?: RefObject<HTMLElement | null>
}) {
  return (
    <WebView ref={props.box as never} style={styles.panel} aria-label={props.label}>
      {props.children}
    </WebView>
  )
}

const styles = StyleSheet.create({
  fold: { gap: space[3], borderTopWidth: 1, borderColor: 'var(--line)', paddingTop: space[2] },
  more: { gap: space[2], marginTop: -space[3] },
  foldBody: { gap: space[4] },
  dialog: { gap: space[4], minWidth: 280 },
  panel: {
    gap: space[3],
    padding: space[4],
    borderWidth: 1,
    borderColor: 'var(--line)',
  },
})
