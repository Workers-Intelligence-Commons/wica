// The service that lets Wicamarades find what was said by its meaning (ADR 0080), and not only by its
// words, which needs none.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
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
          meanwhile="Until then, Wicamarades search by words only."
          onChange={() => setChanging(true)}
        />
      )}
      <Description>
        Wicamarades find what was said before by its words. With the service you set here, they also
        find it when other words were used. That service receives what people and Wicamarades wrote.
      </Description>
      {search === null || changing ? (
        <SettingForm
          label="The service that searches by meaning"
          saved="Wicamarades search by meaning from now on."
          wrong={() =>
            clean(baseUrl) === ''
              ? 'Give the address of the service.'
              : clean(model) === ''
                ? 'Give the name of the model.'
                : clean(price) !== '' && (numberOf(price) ?? -1) < 0
                  ? 'The price is a number of dollars, 0 or more.'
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
            label="Address"
            type="url"
            hint="Of a service that speaks OpenAI’s embeddings API, such as https://api.example.org/v1."
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          <TextInput
            label="Embeddings model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <TextInput
            label="What a million tokens cost, in dollars"
            hint="Leave it empty if you do not know: it then shows as an unknown price, and never as nothing."
            type="number"
            min={0}
            step="any"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
          <SecretField
            label="API key, if it needs one"
            hint={secretHint(search?.key === true && search.baseUrl === clean(baseUrl))}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </SettingForm>
      ) : (
        <Saved title={search.model} about={`At ${search.baseUrl}.`}>
          <Button ref={button} variant="quiet" onClick={() => setChanging(true)} label="Change" />
          <Button variant="quiet" onClick={() => removal.ask(undefined)} label="Remove" />
        </Saved>
      )}
      <Confirm
        {...removal.props}
        title="Stop searching by meaning"
        action="Stop searching"
        question="Stop searching by meaning? Wicamarades go on finding what was said by its words."
      />
    </Stack>
  )
}
