// A Wicamarade, or a quick question, stopped on a failure: what happened and what to do in daily
// words, with the buttons that do it, in one sheet, the same in the hall and in the room.

import { useWords } from '../language/i18n.ts'
import type { ModelsView } from '@workers-intelligence-commons/wica-client'
import type { PayerView } from '@workers-intelligence-commons/wica-client/api'
import { useAccount, useResource } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { explains } from '../explain/explanations.ts'
import { navigate, type SettingsPlace } from '../navigation.ts'
import { LinkButton } from '../Link.tsx'
import { handleOf, useIsGuest, usePeople, useSharedRoom } from '../people/people.ts'
import { useBanks } from '../spending/banks.ts'
import { Payer } from '../spending/Payer.tsx'
import { manages, roleIn } from '../settings/tree.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { Row } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { failureWords } from './failure-words.ts'

/** The name of the provider of `model`, or of the default model when it is `null`. */
export const providerOf = (models: ModelsView | null, model: string | null): string | undefined =>
  models?.models.find((m) => m.id === (model ?? models.default))?.provider.name

/**
 * Who can put credit in what pays for a room, or raise its limit: `bank` when it is the person
 * themselves, who adds it on its page.
 */
function useCredit(room: string, organization: string | undefined, asks: boolean) {
  const t = useWords()

  const { personOf } = usePeople()
  const shared = useSharedRoom(room)
  const banks = useBanks()
  const mine = shared === undefined || shared.level === null
  const guest = useIsGuest()
  const reads = asks && mine && organization === undefined
  const paid = useResource<PayerView | null>(
    async (c) => (reads ? c.payer(room) : ({ ok: true, value: null } as const)),
    `${room} ${reads}`,
  )
  if (organization !== undefined)
    return { chooses: false, bank: null, who: t('failures:anAdminOf', { organization }) }
  // What others ask of a shared Wicamarade is paid by a bank of whoever it belongs to.
  if (!mine) return { chooses: false, bank: null, who: handleOf(personOf(shared.owner)) }
  const id = paid.state === 'ready' ? paid.value?.bank?.id : undefined
  // Without an account they have no key, so only another bank could pay.
  const chooses = !guest || (banks.state === 'ready' && banks.value.lent.some((it) => it.id !== id))
  if (id === undefined || banks.state !== 'ready') return { chooses, bank: null, who: undefined }
  const lent = banks.value.lent.find((it) => it.id === id)
  const owner = lent && banks.value.people.find((it) => it.id === lent.owner)
  return {
    chooses,
    bank: banks.value.banks.some((it) => it.id === id) ? id : null,
    who: owner && handleOf(owner),
  }
}

export function FailureSheet(props: {
  /** The room or the question that stopped. */
  readonly room: string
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
  const t = useWords()

  const account = useAccount()
  const [showing, setShowing] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const provider = providerOf(props.models, props.model)
  const { fix } = failureWords(props.failure)
  const settings = fix === 'settings'
  // The key of an organization is fixed in its own settings, by those who manage it.
  const organization =
    account.state === 'ready'
      ? account.value.organizations.find((o) => o.id === props.organizationId)
      : undefined
  const credit = useCredit(
    props.room,
    props.organizationId === null
      ? undefined
      : (organization?.name ?? t('failures:theOrganization')),
    fix === 'credit' || fix === 'payer',
  )
  const words = failureWords(props.failure, provider, credit.who)
  const chooses =
    credit.chooses && (fix === 'payer' || (fix === 'credit' && credit.who !== undefined))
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
    ? credit.bank !== null && fix === 'credit'
      ? t('failures:itIsYourBankAddCredit')
      : fix === 'payer' && !chooses
        ? credit.who === undefined
          ? t('failures:askWhoeverKeptItWithAn')
          : t('failures:askWhoChoosesWhatPays', { who: credit.who })
        : words.todo
    : shared
      ? administrator
        ? t('failures:itIsTheKeyThisWica')
        : t('failures:itIsTheKeyThisWica2')
      : fixable
        ? words.todo
        : organization === undefined
          ? t('failures:askAnAdminOfTheOrganization')
          : t('failures:askAnAdminOfToFix', { organization: organization.name })
  return (
    <WebView role="status" {...explains('stopped')} style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>
        {t('conversation:stopped', { who: props.who })}
      </WebText>
      <WebText style={classes('wica-result-text')}>{`${words.text} ${todo}`.trimEnd()}</WebText>
      <WebView style={classes('wica-result-actions')}>
        {settings && fixable ? (
          <Button
            variant="primary"
            onClick={() => navigate({ page: 'settings', place })}
            label={t('failures:openSettings')}
          />
        ) : null}
        {words.fix === 'price' ? (
          <LinkButton
            look="primary"
            to={{ page: 'spending', of: props.organizationId, bank: null }}
            label={t('failures:goToSpending')}
          />
        ) : null}
        {words.fix === 'credit' && credit.bank !== null ? (
          <LinkButton
            look="primary"
            to={{ page: 'spending', of: null, bank: credit.bank }}
            label={t('failures:addCredit')}
          />
        ) : null}
        {chooses ? (
          <Button
            variant="primary"
            onClick={() => setChoosing(true)}
            label={t('failures:chooseWhatPays')}
          />
        ) : null}
        {words.fix === 'none' || words.fix === 'payer' ? null : (
          <Button
            variant={(settings && fixable) || words.fix !== 'resume' ? 'ink' : 'primary'}
            busy={props.busy}
            onClick={props.onResume}
            label={t('failures:resume')}
          />
        )}
        {props.children}
        {words.detail === null ? null : (
          <IconButton
            icon="info"
            label={t('failures:whatTheProviderSaid')}
            expanded={showing}
            onPress={() => setShowing(!showing)}
          />
        )}
      </WebView>
      <Dialog
        open={choosing}
        title={t('failures:whatPaysFor', { who: props.who })}
        onClose={() => setChoosing(false)}
      >
        <WebView style={classes('wica-share')}>
          {choosing ? <Payer room={props.room} name={props.who} always /> : null}
          <Row>
            <Button
              variant="primary"
              busy={props.busy}
              onClick={() => {
                setChoosing(false)
                props.onResume()
              }}
              label={t('failures:resume')}
            />
          </Row>
        </WebView>
      </Dialog>
      {showing && words.detail !== null ? (
        <WebText style={classes('wica-details')}>{words.detail}</WebText>
      ) : null}
    </WebView>
  )
}
