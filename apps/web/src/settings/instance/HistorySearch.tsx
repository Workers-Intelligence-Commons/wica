// The service that lets Wicamarades find what was said by its meaning (ADR 0080), and not only by its
// words, which needs none.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useWords } from '../../language/i18n.ts'
import { Stack } from '../../ui/kit.tsx'
import { useFocusBack } from '../../ui/focus.ts'
import { Confirm, Description, useConfirm } from '../frame.tsx'
import {
  clean,
  type InstanceSection,
  numberOf,
  Problem,
  Saved,
  secretHint,
  SettingForm,
  useCheck,
} from './frame.tsx'

export function HistorySearch({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const { search } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const check = useCheck('search', search !== null, JSON.stringify(search))
  const removal = useConfirm(() => client.removeHistorySearch(), reload)
  const [baseUrl, setBaseUrl] = useState(search?.baseUrl ?? '')
  const [model, setModel] = useState(search?.model ?? '')
  const [price, setPrice] = useState(search?.price == null ? '' : String(search.price))
  const [key, setKey] = useState('')
  return (
    <Stack>
      {search === null || changing ? null : (
        <Problem
          check={check}
          meanwhile={t('instance:searchMeanwhile')}
          onChange={() => setChanging(true)}
        />
      )}
      <Description>{t('instance:searchAbout')}</Description>
      {search === null || changing ? (
        <SettingForm
          label={t('instance:searchForm')}
          saved={t('instance:searchSaved')}
          wrong={() =>
            clean(baseUrl) === ''
              ? t('instance:giveServiceAddress')
              : clean(model) === ''
                ? t('instance:giveModelName')
                : clean(price) !== '' && (numberOf(price) ?? -1) < 0
                  ? t('instance:priceWrong')
                  : null
          }
          save={() =>
            client.setHistorySearch({
              baseUrl: clean(baseUrl),
              model: clean(model),
              ...(clean(price) === '' ? {} : { price: numberOf(price) ?? 0 }),
              ...(clean(key) === '' ? {} : { key: clean(key) }),
            })
          }
          onDone={async () => {
            await reload()
            setKey('')
            setChanging(false)
          }}
          onCancel={search === null ? undefined : () => setChanging(false)}
        >
          <TextInput
            label={t('instance:address')}
            type="url"
            hint={t('instance:searchAddressHint')}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          <TextInput
            label={t('instance:searchModel')}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <TextInput
            label={t('instance:searchPrice')}
            hint={t('instance:searchPriceHint')}
            type="number"
            min={0}
            step="any"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
          <SecretField
            label={t('instance:apiKey')}
            hint={secretHint(search?.key === true && search.baseUrl === clean(baseUrl))}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </SettingForm>
      ) : (
        <Saved title={search.model} about={t('instance:at', { address: search.baseUrl })}>
          <Button
            ref={button}
            variant="quiet"
            onClick={() => setChanging(true)}
            label={t('instance:change')}
          />
          <Button
            variant="quiet"
            onClick={() => removal.ask(undefined)}
            label={t('instance:remove')}
          />
        </Saved>
      )}
      <Confirm
        {...removal.props}
        title={t('instance:stopSearch')}
        action={t('instance:stopSearching')}
        question={t('instance:stopSearchAsk')}
      />
    </Stack>
  )
}
