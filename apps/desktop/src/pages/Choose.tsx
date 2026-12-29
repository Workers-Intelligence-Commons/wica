import { useState } from 'react'
import { Button, PageTitle, Sheet, TextInput } from '@workers-intelligence-commons/components'
import type { AppState } from '../bridge.ts'
import { useAsking } from './application.ts'

/** The first page: where the person's Wica is. */
export function Choose({ state }: { readonly state: AppState }) {
  const { ask, asking, problem } = useAsking()
  const [address, setAddress] = useState(state.linked ?? '')
  const [last, setLast] = useState<'online' | 'address' | null>(null)
  return (
    <main className="page">
      <PageTitle text="Where Wica lives" />
      <p className="lead">
        Your Wicamarades need a place to live. You can change it later, and each place keeps its own
        conversations.
      </p>
      {state.linked !== null && (
        <p role="status">
          The link you opened leads to a Wica that you have not chosen, at {state.linked}. Choose it
          below only if you know who keeps it.
        </p>
      )}
      <div className="places">
        <Sheet title="Wica online" tone="red">
          <p>
            You find the same Wicamarades here, on your phone and on any other computer. They keep
            working when this computer is off. You sign in with your email.
          </p>
          {problem !== null && last === 'online' && <p role="alert">{problem}</p>}
          <Button
            label="Use Wica online"
            variant="primary"
            busy={asking === 'choose-online'}
            disabled={asking !== null}
            onClick={() => {
              setLast('online')
              void ask({ do: 'choose-online' })
            }}
          />
        </Sheet>
        <Sheet title="On this computer">
          <p>
            Wica keeps everything here, and you do not sign in. Your Wicamarades work while this
            computer is on, and you do not reach them from your phone.
          </p>
          <Button
            label="Use this computer"
            busy={asking === 'choose-here'}
            disabled={asking !== null}
            onClick={() => void ask({ do: 'choose-here' })}
          />
        </Sheet>
        <Sheet title="Another Wica" tone="ochre">
          <form
            onSubmit={(event) => {
              event.preventDefault()
              setLast('address')
              void ask({ do: 'choose-address', address })
            }}
          >
            <p>
              Someone you know, or the place you work at, keeps a Wica and gave you its address.
            </p>
            <TextInput
              label="Address"
              placeholder="wica.example.org"
              value={address}
              autoComplete="url"
              spellCheck={false}
              error={last === 'address' ? problem : null}
              onChange={(event) => setAddress(event.target.value)}
            />
            <Button
              type="submit"
              label="Open this Wica"
              busy={asking === 'choose-address'}
              disabled={asking !== null}
            />
          </form>
        </Sheet>
      </div>
      {state.chosen !== null && (
        <Button
          label="Keep the present one"
          variant="quiet"
          onClick={() => void ask({ do: 'open-wica' })}
        />
      )}
    </main>
  )
}
