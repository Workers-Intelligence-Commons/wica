import { Button, PageTitle } from '@workers-intelligence-commons/components'
import type { Chosen } from '../bridge.ts'
import { useAsking } from './application.ts'

/** What stops when the application does, before it does. */
export function Quit({ chosen }: { readonly chosen: Chosen | null }) {
  const { ask, asking } = useAsking()
  return (
    <main className="page">
      <PageTitle text="Quit Wica" />
      <p>
        {chosen?.kind === 'elsewhere'
          ? 'Reminders will not ring on this computer any more, and your Wicamarades will not reach it. They keep working elsewhere.'
          : 'Your reminders will not ring any more, and your Wicamarades stop working. What was due meanwhile is done when you open Wica again.'}
      </p>
      <div className="actions">
        <Button
          label="Quit"
          variant="primary"
          busy={asking === 'quit'}
          onClick={() => void ask({ do: 'quit', yes: true })}
        />
        <Button
          label="Keep it running"
          variant="quiet"
          onClick={() => void ask({ do: 'quit', yes: false })}
        />
      </div>
    </main>
  )
}
