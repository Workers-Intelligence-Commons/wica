// The services that sign people in only through a client registered with them (ADR 0064, 0080). An
// administrator registers this Wica with the vendor, and gives here what the vendor answered.

import type { InstanceSettingsView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { listed } from '../../language/format.ts'
import { say, useWords } from '../../language/i18n.ts'
import { OutLink } from '../../Link.tsx'
import { useNotice } from '../../notices.tsx'
import { Failure, Help, Ledger, P, Row, RowItem, Rows, RowWords, Spacer } from '../../ui/kit.tsx'
import { space, text } from '../../ui/theme.ts'
import { WebText } from '../../ui/web.ts'
import { Confirm, useChanges, useConfirm } from '../frame.tsx'
import { REGISTRATION_PAGES } from '../key-pages.ts'
import { clean, type InstanceSection, saidBy, secretHint } from './frame.tsx'

type Client = InstanceSettingsView['clients'][number]

export function RegisteredServices({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const [changing, setChanging] = useState<Client | null>(null)
  const removal = useConfirm((it: Client) => client.removeConnectorClient(it.vendor), reload)
  return (
    <>
      <Rows>
        {settings.clients.map((it) => (
          <RowItem key={it.vendor} named={it.vendor}>
            <RowWords>
              <WebText style={text.cue}>{it.name}</WebText>
              <Help>
                {it.clientId === null
                  ? t('instance:clientMissing', { names: listed(it.opens) })
                  : it.secret
                    ? t('instance:clientOffers', { names: listed(it.opens) })
                    : t('instance:clientLost', { names: listed(it.opens) })}
              </Help>
            </RowWords>
            <Spacer />
            <Row gap={space[1]}>
              <Button
                variant="quiet"
                aria-label={t(
                  it.clientId === null ? 'instance:setUpNamed' : 'instance:changeNamed',
                  { name: it.name },
                )}
                onClick={() => setChanging(it)}
                label={it.clientId === null ? t('instance:setUp') : t('instance:change')}
              />
              {it.clientId === null ? null : (
                <Button
                  variant="quiet"
                  aria-label={t('instance:removeNamed', { name: it.name })}
                  onClick={() => removal.ask(it)}
                  label={t('instance:remove')}
                />
              )}
            </Row>
          </RowItem>
        ))}
      </Rows>
      <Confirm
        {...removal.props}
        title={t('instance:removeRegistration')}
        action={t('instance:remove')}
        question={t('instance:removeClientAsk', { name: removal.asked?.name ?? '' })}
      />
      {changing === null ? null : (
        <ClientWindow
          client={changing}
          returnAddress={settings.clientReturnAddress}
          onClose={() => setChanging(null)}
          onSaved={async () => {
            await reload()
            setChanging(null)
          }}
        />
      )}
    </>
  )
}

function ClientWindow(props: {
  readonly client: Client
  readonly returnAddress: string
  readonly onClose: () => void
  readonly onSaved: () => Promise<void>
}) {
  const t = useWords()
  const wica = useWicaClient()
  const notice = useNotice()
  const { client } = props
  const changes = useChanges(props.onSaved)
  const [clientId, setClientId] = useState(client.clientId ?? '')
  const [clientSecret, setClientSecret] = useState('')
  const same = client.clientId !== null && client.clientId === clean(clientId)
  const kept = same && client.secret
  const page = REGISTRATION_PAGES[client.vendor]
  const save = async () => {
    if (changes.busy) return
    if (clean(clientId) === '') return changes.setFailure(t('instance:giveClientId'))
    if (clean(clientSecret) === '' && !kept)
      return changes.setFailure(t('instance:giveClientSecret'))
    const saved = await changes.run(
      () =>
        wica.setConnectorClient(client.vendor, {
          clientId: clean(clientId),
          ...(clean(clientSecret) === '' ? {} : { clientSecret: clean(clientSecret) }),
        }),
      saidBy,
    )
    if (saved !== null)
      notice({ text: say('instance:clientSaved', { names: listed(client.opens) }) })
  }
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('instance:registerWith', { name: client.name })}
      closeLabel={t('common:close')}
    >
      <View style={styles.window}>
        <P>{t('instance:registerHow', { name: client.name })}</P>
        <Ledger>{props.returnAddress}</Ledger>
        <Row gap={space[2]}>
          <Button
            variant="quiet"
            onClick={() => {
              void navigator.clipboard?.writeText(props.returnAddress)
              notice({ text: say('instance:addressCopied') })
            }}
            label={t('instance:copyAddress')}
          />
          {page === undefined ? null : (
            <OutLink href={page} newTab alone>
              {t('instance:openSite', { name: client.name })}
            </OutLink>
          )}
        </Row>
        <TextInput
          label={t('instance:clientId')}
          hint={t('instance:clientIdHint', { name: client.name })}
          autoComplete="off"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        />
        <SecretField
          label={t('instance:clientSecret')}
          hint={secretHint(kept, same && !client.secret)}
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={changes.busy}
            onClick={() => void save()}
            label={t('instance:save')}
          />
        </Row>
      </View>
    </Dialog>
  )
}

const styles = StyleSheet.create({ window: { gap: space[4], minWidth: 260, maxWidth: 560 } })
