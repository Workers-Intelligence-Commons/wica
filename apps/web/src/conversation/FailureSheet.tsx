// A Wicamarade, or a quick question, stopped on a failure: what happened and what to do in daily
// words, with the buttons that do it, in one sheet, the same in the hall and in the room.

import type { ModelsView } from '@workers-intelligence-commons/wica-client'
import { useAccount } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { explains } from '../explain/explanations.ts'
import { navigate, type SettingsPlace } from '../navigation.ts'
import { LinkButton } from '../Link.tsx'
import { manages, roleIn } from '../settings/tree.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { failureWords } from './failure-words.ts'

/** The name of the provider of `model`, or of the default model when it is `null`. */
export const providerOf = (models: ModelsView | null, model: string | null): string | undefined =>
  models?.models.find((m) => m.id === (model ?? models.default))?.provider.name

export function FailureSheet(props: {
  /** Who stopped: a Wicamarade's name, or Wica for a quick question. */
  readonly who: string
  readonly failure: string
  readonly models: ModelsView | null
  readonly model: string | null
  /** The organization the conversation works for, whose own access to models it uses. */
  readonly organizationId: string | null
  readonly busy: boolean
  readonly onResume: () => void
  /** Another way on, such as into the room. */
  readonly children?: ReactNode
}) {
  const account = useAccount()
  const [showing, setShowing] = useState(false)
  const words = failureWords(props.failure, providerOf(props.models, props.model))
  const settings = words.fix === 'settings'
  // The key of an organization is fixed in its own settings, by those who manage it.
  const organization =
    account.state === 'ready'
      ? account.value.organizations.find((o) => o.id === props.organizationId)
      : undefined
  const role =
    account.state === 'ready' && props.organizationId !== null
      ? roleIn({ account: account.value, singlePerson: false, several: true }, props.organizationId)
      : null
  // A model this Wica gives to everyone has no key among the person's own.
  const access = props.models?.models.find(
    (m) => m.id === (props.model ?? props.models?.default),
  )?.access
  const shared = props.models !== null && access !== 'person' && access !== 'organization'
  const administrator = account.state === 'ready' && account.value.administrator
  const fixable = shared || props.organizationId === null || (role !== null && manages(role))
  const place: SettingsPlace =
    shared && administrator
      ? { group: 'wica', section: 'models' }
      : shared || props.organizationId === null
        ? { group: 'you', section: 'models' }
        : { group: 'organization', organizationId: props.organizationId, section: 'models' }
  const todo = !settings
    ? words.todo
    : shared
      ? administrator
        ? 'It is the key this Wica gives to everyone: fix it in Settings, then resume.'
        : 'It is the key this Wica gives to everyone: ask its administrator to fix it, or connect a model of your own.'
      : fixable
        ? words.todo
        : `Ask an admin of ${organization?.name ?? 'the organization'} to fix the key, then resume.`
  return (
    <WebView role="status" {...explains('stopped')} style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{`${props.who} stopped`}</WebText>
      <WebText style={classes('wica-result-text')}>{`${words.text} ${todo}`.trimEnd()}</WebText>
      <WebView style={classes('wica-result-actions')}>
        {settings && fixable ? (
          <Button
            variant="primary"
            onClick={() => navigate({ page: 'settings', place })}
            label="Open Settings"
          />
        ) : null}
        {words.fix === 'price' ? (
          <LinkButton
            look="primary"
            to={{ page: 'spending', of: props.organizationId, bank: null }}
            label="Go to Spending"
          />
        ) : null}
        {words.fix === 'none' ? null : (
          <Button
            variant={(settings && fixable) || words.fix === 'price' ? 'ink' : 'primary'}
            busy={props.busy}
            onClick={props.onResume}
            label="Resume"
          />
        )}
        {props.children}
        {words.detail === null ? null : (
          <IconButton
            icon="info"
            label="What the provider said"
            expanded={showing}
            onPress={() => setShowing(!showing)}
          />
        )}
      </WebView>
      {showing && words.detail !== null ? (
        <WebText style={classes('wica-details')}>{words.detail}</WebText>
      ) : null}
    </WebView>
  )
}
