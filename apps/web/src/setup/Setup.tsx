// Setup, full screen, with no rail and no sidebar: one conversation with the house crab, which
// leads it and holds what it says on its card. A model of the person's own talks there, or else one
// an organization of theirs pays for, which the Wicamarades made there then work for. Without any,
// the crab speaks with words written in advance and the providers lie under its welcome, each on
// its paper; once a model answers, that model takes the same conversation over, reads
// what was said and asks about the person's days. Setup ends when the person finishes or skips
// it, which Wica keeps for them, and it never shows by itself again: a button of the settings opens
// the same conversation, to read it or to ask for more Wicamarades.

import type {
  AccountView,
  ConversationView,
  ModelsView,
  ModelView,
  ProviderAccessView,
} from '@workers-intelligence-commons/wica-client'
import {
  type Resource,
  useAccount,
  useModelAccess,
  useModels,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Badge, Button, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { Crab } from '@workers-intelligence-commons/wica-crab'
import { ProviderLogo } from '../composer/ProviderLogo.tsx'
import { Conversation } from '../conversation/Conversation.tsx'
import type { Answers, Led } from '../conversation/led.ts'
import { CRAB } from '../conversation/TurnView.tsx'
import { describe } from '../failures.ts'
import { say, useWords } from '../language/i18n.ts'
import { navigate, type Route } from '../navigation.ts'
import { KeyWindow, SignInWindow } from '../settings/Models.tsx'
import { keepOrganization, keptOrganization } from '../shell/organization.tsx'
import { ConnectionLine } from '../shell/ConnectionLine.tsx'
import { Failure, Unread, WicaMark } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { providerWords, setupName, setupProviders } from './setup.ts'

/** The languages the crab offers, each in its own words; the person writes any other. */
// no translation: each language names itself.
const LANGUAGES = 'English|Français|Español|Deutsch|Português|Italiano|العربية|中文'.split('|')

/** The languages stand under the crab's question about them. */
const languagesOf: Led['answersTo'] = (last): Answers | null =>
  last.meta?.['house'] === 'language'
    ? {
        label: say('setup:languages'),
        choices: LANGUAGES,
        placeholder: say('setup:otherLanguage'),
      }
    : null

/** The section of the settings that opens the conversation again. */
const FROM_SETTINGS: Route = {
  page: 'settings',
  place: { group: 'you', section: 'wicamarades' },
}

/** The conversation with the house crab, and whether a model answers in it. */
type Opened = { readonly conversation: ConversationView; readonly talks: boolean }

/**
 * The models setup offers: only those `payer` pays for, the person or the organization the
 * conversation works for, the first one chosen, since Wica lends none to set things up.
 */
export function ownOnly(
  models: Resource<ModelsView>,
  payer: 'person' | 'organization' = 'person',
): Resource<ModelsView> {
  return offered(models, (model) => model.access === payer)
}

/** The models that `may` answer, the first of them the default when the default is not one. */
export function offered(
  models: Resource<ModelsView>,
  may: (model: ModelView) => boolean,
): Resource<ModelsView> {
  if (models.state !== 'ready') return models
  const own = models.value.models.filter(may)
  const [first] = own
  const kept = own.some((m) => m.id === models.value.default)
  return {
    ...models,
    value: {
      ...models.value,
      models: own,
      ...(kept || first === undefined
        ? {}
        : {
            default: first.id,
            defaultLevel: first.access === 'shared' ? 'reachable' : (first.access ?? 'reachable'),
          }),
    },
  }
}

export function Setup(props: {
  readonly account: AccountView
  /** The person came back to the conversation from the settings, once their setup was over. */
  readonly reopened?: boolean
  /** Setup ended, finished or skipped, or the person leaves the conversation; the page goes to `to`. */
  readonly onEnd: (to: Route) => void
}) {
  const t = useWords()
  const reopened = props.reopened === true
  const client = useWicaClient()
  const [opened, setOpened] = useState<Opened | null>(null)
  const organizationId = opened?.conversation.organizationId ?? null
  const models = useModels(organizationId ?? undefined)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Opening again once a provider is connected lets the crab ask about the person's days.
  // Setup shows by itself to whoever began this conversation, so someone it was never due to ends it
  // before they open the conversation: otherwise it would take their next visit.
  const neverEnded = reopened && props.account.setupEndedAt === null
  const open = useCallback(async () => {
    if (neverEnded) {
      const ended = await client.endSetup()
      if (!ended.ok) return setFailure(describe(ended.failure))
    }
    const answer = await client.openSetup(keptOrganization())
    if (!answer.ok) return setFailure(describe(answer.failure))
    setFailure(null)
    setOpened(answer.value)
  }, [client, neverEnded])
  useEffect(() => {
    void open()
  }, [open])
  const end = async () => {
    if (busy) return
    if (reopened) return props.onEnd(FROM_SETTINGS)
    // The Wicamarades made for an organization are among its rooms, so the person arrives there.
    if (organizationId !== null) keepOrganization(organizationId)
    setBusy(true)
    const ended = await client.endSetup()
    setBusy(false)
    if (!ended.ok) return setFailure(describe(ended.failure))
    props.onEnd({ page: 'home' })
  }
  const own = useMemo(
    () => ownOnly(models, organizationId === null ? 'person' : 'organization'),
    [models, organizationId],
  )
  const payer = props.account.organizations.find((o) => o.id === organizationId)

  return (
    // Reopened, it is a page of the frame, which has the main region and the line on the connection.
    <WebView {...(reopened ? {} : { role: 'main' as const })} style={classes('wica-setup')}>
      {reopened ? null : <ConnectionLine />}
      <WebView style={classes('wica-setup-head')}>
        <WebView style={classes('wica-setup-mark')}>
          <WicaMark height={36} />
          <WebText role="heading" aria-level={1} style={classes('wica-setup-title')}>
            {reopened ? t('common:houseCrab') : t('setup:title')}
          </WebText>
        </WebView>
        <WebView style={classes('wica-setup-end')}>
          <Button
            variant="quiet"
            busy={busy}
            onClick={() => void end()}
            label={
              reopened ? t('setup:goBack') : opened?.talks ? t('setup:finish') : t('setup:skip')
            }
          />
        </WebView>
      </WebView>
      {failure === null || opened === null ? null : (
        <WebView style={classes('wica-setup-failure')}>
          <Failure>{failure}</Failure>
        </WebView>
      )}
      {payer === undefined ? null : (
        <WebText style={classes('wica-setup-payer')}>
          {t('setup:pays', { name: payer.name })}
        </WebText>
      )}
      <WebView style={classes('wica-setup-talk')}>
        {opened === null ? (
          failure === null ? (
            <Skeleton
              lines={4}
              label={reopened ? t('setup:openingConversation') : t('setup:openingSetup')}
            />
          ) : (
            <Unread onRetry={open}>{failure}</Unread>
          )
        ) : (
          <Conversation
            conversation={opened.conversation}
            models={own}
            replier={t('common:houseCrab')}
            crab={null}
            placeholder={t('setup:write')}
            led={{
              figure: () => <Crab house pose="hold" size={CRAB} />,
              look: 'wica-house-turn',
              answersTo: languagesOf,
              instead: opened.talks ? null : (
                <ProviderPapers
                  onConnected={() => {
                    void models.reload()
                    void open()
                  }}
                />
              ),
            }}
          />
        )}
      </WebView>
    </WebView>
  )
}

/** The conversation opened again from the settings, once setup is over, full screen as setup is. */
export function HouseAgain() {
  const t = useWords()
  const account = useAccount()
  if (account.state === 'loading')
    return <Skeleton lines={6} label={t('setup:openingConversation')} />
  if (account.state === 'failed')
    return <Unread onRetry={account.reload}>{describe(account.failure)}</Unread>
  return <Setup account={account.value} reopened onEnd={navigate} />
}

/** A piece of paper laid under the crab's card: one provider to connect. */
function Paper(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <WebView role="group" aria-label={props.label} style={classes('wica-paper')}>
      {props.children}
    </WebView>
  )
}

/**
 * The providers to connect, each on its paper: first those joined by signing in, then those that
 * need a key, then OpenCode Go apart.
 */
export function ProviderPapers(props: { readonly onConnected: () => void }) {
  const t = useWords()
  const access = useModelAccess({ kind: 'person' })
  const [keyFor, setKeyFor] = useState<ProviderAccessView | null>(null)
  const [signInTo, setSignInTo] = useState<ProviderAccessView | null>(null)
  if (access.state === 'loading') return <Skeleton lines={3} label={t('setup:loadingProviders')} />
  if (access.state === 'failed')
    return <Unread onRetry={access.reload}>{describe(access.failure)}</Unread>
  const { notice, providers } = access.value
  const { first, keys, apart } = setupProviders(providers)
  const paper = (provider: ProviderAccessView) => {
    const name = setupName(provider)
    // A provider of the first group connects by its sign-in; the others by a key.
    const signs = first.includes(provider) && provider.signIn !== null
    return (
      <Paper key={provider.id} label={name}>
        <WebView style={classes('wica-paper-head')}>
          <WebView style={classes('wica-paper-logo')} aria-hidden>
            <ProviderLogo provider={provider} />
          </WebView>
          <WebText style={classes('wica-paper-name')}>{name}</WebText>
        </WebView>
        <WebText style={classes('wica-paper-text')}>{providerWords(provider)}</WebText>
        <WebView style={classes('wica-paper-act')}>
          {provider.connection !== null ? (
            <Badge status="admitted">{t('setup:connected')}</Badge>
          ) : (
            <Button
              onClick={() => (signs ? setSignInTo(provider) : setKeyFor(provider))}
              label={
                signs
                  ? provider.signIn
                    ? t('models:signInWith', { name: provider.signIn.name })
                    : t('setup:signIn')
                  : t('setup:addKey')
              }
            />
          )}
        </WebView>
      </Paper>
    )
  }
  const group = (label: string, list: readonly ProviderAccessView[]) =>
    list.length === 0 ? null : (
      <WebView role="group" aria-label={label} style={classes('wica-setup-papers')}>
        {list.map(paper)}
      </WebView>
    )
  return (
    <WebView style={classes('wica-setup-providers')}>
      {group(t('setup:signIn'), first)}
      {keys.length === 0 ? null : (
        <WebText role="heading" aria-level={2} style={classes('wica-setup-group')}>
          {t('setup:withKey')}
        </WebText>
      )}
      {group(t('setup:withKey'), keys)}
      {apart.length === 0 ? null : (
        <WebText role="heading" aria-level={2} style={classes('wica-setup-group')}>
          {t('setup:forCoding')}
        </WebText>
      )}
      {group(t('setup:forCoding'), apart)}
      {keyFor ? (
        <KeyWindow
          provider={keyFor}
          notice={notice}
          owner={{ kind: 'person' }}
          onClose={() => setKeyFor(null)}
          onConnected={() => {
            setKeyFor(null)
            void access.reload()
            props.onConnected()
          }}
        />
      ) : null}
      {signInTo ? (
        <SignInWindow
          provider={signInTo}
          notice={notice}
          owner={{ kind: 'person' }}
          onClose={() => {
            setSignInTo(null)
            void access.reload()
          }}
          // The sign-in happened on the provider's page, in another tab: setup goes on by itself.
          onConnected={() => {
            setSignInTo(null)
            void access.reload()
            props.onConnected()
          }}
        />
      ) : null}
    </WebView>
  )
}
