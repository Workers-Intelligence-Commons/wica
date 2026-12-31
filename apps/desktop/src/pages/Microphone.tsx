import { Button, Question as Sheet } from '@workers-intelligence-commons/components'
import type { AppState } from '../bridge.ts'
import { useAsking } from './application.ts'
import { say } from './words.tsx'

/** The first time a Wica elsewhere asks for the microphone (ADR 0092). */
export function Microphone({ microphone }: { readonly microphone: AppState['microphone'] }) {
  const { ask, asking } = useAsking()
  if (microphone === null) return null
  const { from } = microphone
  const answer = (allow: boolean) => void ask({ do: 'microphone', from, allow })
  return (
    <main className="page">
      <Sheet
        from={say('desktop', 'askedFrom')}
        question={say('desktop', 'microphoneAsk')}
        actions={
          <>
            <Button
              label={say('desktop', 'microphoneAllow')}
              variant="primary"
              disabled={asking !== null}
              onClick={() => answer(true)}
            />
            <Button
              label={say('desktop', 'microphoneRefuse')}
              disabled={asking !== null}
              onClick={() => answer(false)}
            />
          </>
        }
      >
        <p className="asked">{from}</p>
        <p>{say('desktop', 'microphoneText')}</p>
      </Sheet>
    </main>
  )
}
