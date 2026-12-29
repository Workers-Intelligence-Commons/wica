import { Button, PageTitle } from '@workers-intelligence-commons/components'
import type { Chosen } from '../bridge.ts'
import { useAsking } from './application.ts'
import { say } from './words.tsx'

/** What stops when the application does, before it does. */
export function Quit({ chosen }: { readonly chosen: Chosen | null }) {
  const { ask, asking } = useAsking()
  return (
    <main className="page">
      <PageTitle text={say('desktop', 'quitTitle')} />
      <p>
        {chosen?.kind === 'elsewhere'
          ? say('desktop', 'quitElsewhere')
          : say('desktop', 'quitHere')}
      </p>
      <div className="actions">
        <Button
          label={say('desktop', 'quit')}
          variant="primary"
          busy={asking === 'quit'}
          onClick={() => void ask({ do: 'quit', yes: true })}
        />
        <Button
          label={say('desktop', 'quitKeep')}
          variant="quiet"
          onClick={() => void ask({ do: 'quit', yes: false })}
        />
      </div>
    </main>
  )
}
