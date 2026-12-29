import { Button, Question as Sheet } from '@workers-intelligence-commons/components'
import type { AppState } from '../bridge.ts'
import { useAsking } from './application.ts'

/** The first time a Wica elsewhere asks for the microphone (ADR 0092). */
export function Microphone({ microphone }: { readonly microphone: AppState['microphone'] }) {
  const { ask, asking } = useAsking()
  if (microphone === null) return null
  const { from } = microphone
  const answer = (allow: boolean) => void ask({ do: 'microphone', from, allow })
  return (
    <main className="page">
      <Sheet
        from="on this computer"
        question="A Wica asks to use your microphone"
        actions={
          <>
            <Button
              label="Allow"
              variant="primary"
              disabled={asking !== null}
              onClick={() => answer(true)}
            />
            <Button label="Refuse" disabled={asking !== null} onClick={() => answer(false)} />
          </>
        }
      >
        <p className="asked">{from}</p>
        <p>
          It can then listen whenever its window is open. You can change your answer in the settings
          of this computer.
        </p>
      </Sheet>
    </main>
  )
}
