// How this Wica tells visitors apart (ADR 0081): what it sees of who reads this page, and, behind a
// proxy it does not know by itself, the header in which that proxy says who each visitor is.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Sheet, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useWords } from '../../language/i18n.ts'
import { Words } from '../../language/Words.tsx'
import { Failure, Heading, Help, Ledger, P, Row, Stack } from '../../ui/kit.tsx'
import { useFocusBack } from '../../ui/focus.ts'
import { space } from '../../ui/theme.ts'
import { WebView } from '../../ui/web.ts'
import { Confirm, useChanges, useConfirm } from '../frame.tsx'
import { type InstanceSection, numberOf, saidBy, Saved, SettingForm } from './frame.tsx'

/** Whether Wica sees nothing of who reads this page, which its administrator has to know. */
export const seesNobody = ({ visitors }: InstanceSection['settings']) =>
  visitors !== null && visitors.address === null

export function Visitors({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const { visitors } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const removal = useConfirm<true>(() => client.removeProxy(), reload)
  if (visitors === null) return null
  const { proxy, address, through } = visitors
  const set = () => setChanging(true)
  return (
    <>
      <Heading level={3}>{t('instance:visitors')}</Heading>
      {address === null ? (
        <View role="alert">
          <Sheet tone="red" title={t('instance:unknownVisitors')}>
            <View style={styles.sheet}>
              <P>
                {proxy !== null
                  ? t('instance:proxySilent')
                  : through === null
                    ? t('instance:addressUnseen')
                    : t('instance:addressPrivate', { address: through })}
              </P>
              <P>{t('instance:unknownRisk')}</P>
              <P>{t('instance:unknownRemedy')}</P>
              {changing ? null : (
                <Row>
                  <Button
                    ref={button}
                    onClick={set}
                    label={
                      proxy === null ? t('instance:setTheProxy') : t('instance:changeTheProxy')
                    }
                  />
                </Row>
              )}
            </View>
          </Sheet>
        </View>
      ) : (
        <P>
          <Words of="instance:seenAt" values={{ address }} parts={{ c: <Ledger /> }} />
        </P>
      )}
      {changing ? (
        <ProxyForm
          visitors={visitors}
          onDone={async () => {
            await reload()
            setChanging(false)
          }}
          onCancel={() => setChanging(false)}
        />
      ) : proxy !== null ? (
        <Saved
          title={t('instance:proxyHeader', { header: proxy.header })}
          about={
            proxy.from.length === 0
              ? t('instance:proxies', { count: proxy.count })
              : t('instance:proxiesFrom', { count: proxy.count, addresses: proxy.from.join(', ') })
          }
        >
          {address === null ? null : (
            <Button ref={button} variant="quiet" onClick={set} label={t('instance:change')} />
          )}
          <Button variant="quiet" onClick={() => removal.ask(true)} label={t('instance:remove')} />
        </Saved>
      ) : address === null ? null : (
        <Row>
          <Button ref={button} variant="quiet" onClick={set} label={t('instance:setAProxy')} />
        </Row>
      )}
      <Confirm
        {...removal.props}
        title={t('instance:removeProxy')}
        action={t('instance:remove')}
        question={t('instance:removeProxyAsk')}
      />
    </>
  )
}

function ProxyForm(props: {
  readonly visitors: NonNullable<InstanceSection['settings']['visitors']>
  readonly onDone: () => Promise<void>
  readonly onCancel: () => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const { proxy, address, through } = props.visitors
  const changes = useChanges()
  const [header, setHeader] = useState(proxy?.header ?? 'X-Forwarded-For')
  const [count, setCount] = useState(String(proxy?.count ?? 1))
  const [from, setFrom] = useState(proxy?.from.join(', ') ?? '')
  const [seen, setSeen] = useState<string | null>(null)
  const body = () => ({ header, count: numberOf(count) ?? 0, from })
  /** What was tried is said only while the fields still hold it. */
  const typed = (change: (value: string) => void) => (e: { target: { value: string } }) => {
    setSeen(null)
    change(e.target.value)
  }
  const look = async () => {
    if (changes.busy) return
    setSeen(null)
    const found = await changes.run(() => client.tryProxy(body()), saidBy)
    if (found !== null) setSeen(found.address)
  }
  return (
    <SettingForm
      label={t('instance:proxyForm')}
      typed={JSON.stringify([header, count, from])}
      saved={t('instance:proxySaved')}
      wrong={() => (header.trim() === '' ? t('instance:giveHeader') : null)}
      save={() => client.setProxy(body())}
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <TextInput
        label={t('instance:header')}
        hint={t('instance:headerHint')}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={header}
        onChange={typed(setHeader)}
      />
      <TextInput
        label={t('instance:proxyCount')}
        hint={t('instance:proxyCountHint')}
        type="number"
        min={1}
        max={10}
        value={count}
        onChange={typed(setCount)}
      />
      <TextInput
        label={t('instance:proxyAddresses')}
        hint={
          through === null && address !== null
            ? t('instance:proxyNeeded', { address })
            : t('instance:proxyOptional')
        }
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={from}
        onChange={typed(setFrom)}
      />
      <Stack gap={space[2]}>
        <Row>
          <Button
            variant="quiet"
            busy={changes.busy}
            onClick={() => void look()}
            label={t('instance:tryIt')}
          />
        </Row>
        <WebView role="status">
          {seen === null ? null : (
            <P>
              <Words of="instance:wouldSee" values={{ address: seen }} parts={{ c: <Ledger /> }} />
            </P>
          )}
        </WebView>
        <Failure>{changes.failure}</Failure>
      </Stack>
      <Help>{t('instance:proxyWarning')}</Help>
    </SettingForm>
  )
}

const styles = StyleSheet.create({ sheet: { gap: space[3] } })
