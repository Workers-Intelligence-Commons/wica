import { useState } from 'react'
import { Button, PageTitle, Sheet, TextInput } from '@workers-intelligence-commons/components'
import type { AppState } from '../bridge.ts'
import { useAsking } from './application.ts'
import { say } from './words.tsx'

/** The first page: where the person's Wica is. */
export function Choose({ state }: { readonly state: AppState }) {
  const { ask, asking, problem } = useAsking()
  const [address, setAddress] = useState(state.linked ?? '')
  const [last, setLast] = useState<'online' | 'address' | null>(null)
  return (
    <main className="page">
      <PageTitle text={say('desktop', 'chooseTitle')} />
      <p className="lead">{say('desktop', 'chooseLead')}</p>
      {state.linked !== null && (
        <p role="status">{say('desktop', 'linked', { address: state.linked })}</p>
      )}
      <div className="places">
        <Sheet title={say('desktop', 'onlineTitle')} tone="red">
          <p>{say('desktop', 'onlineText')}</p>
          {problem !== null && last === 'online' && <p role="alert">{problem}</p>}
          <Button
            label={say('desktop', 'onlineUse')}
            variant="primary"
            busy={asking === 'choose-online'}
            disabled={asking !== null}
            onClick={() => {
              setLast('online')
              void ask({ do: 'choose-online' })
            }}
          />
        </Sheet>
        <Sheet title={say('desktop', 'hereTitle')}>
          <p>{say('desktop', 'hereText')}</p>
          <Button
            label={say('desktop', 'hereUse')}
            busy={asking === 'choose-here'}
            disabled={asking !== null}
            onClick={() => void ask({ do: 'choose-here' })}
          />
        </Sheet>
        <Sheet title={say('desktop', 'otherTitle')} tone="ochre">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              setLast('address')
              void ask({ do: 'choose-address', address })
            }}
          >
            <p>{say('desktop', 'otherText')}</p>
            <TextInput
              label={say('desktop', 'otherAddress')}
              placeholder="wica.example.org"
              value={address}
              autoComplete="url"
              spellCheck={false}
              error={last === 'address' ? problem : null}
              onChange={(event) => setAddress(event.target.value)}
            />
            <Button
              type="submit"
              label={say('desktop', 'otherUse')}
              busy={asking === 'choose-address'}
              disabled={asking !== null}
            />
          </form>
        </Sheet>
      </div>
      {state.chosen !== null && (
        <Button
          label={say('desktop', 'keepPresent')}
          variant="quiet"
          onClick={() => void ask({ do: 'open-wica' })}
        />
      )}
    </main>
  )
}
