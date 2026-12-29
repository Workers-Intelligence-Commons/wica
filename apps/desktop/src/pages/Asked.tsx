import { Button, Question as Sheet } from '@workers-intelligence-commons/components'
import type { SettingsAddition } from '@workers-intelligence-commons/wica-machine'
import type { Question } from '../engine/port.ts'
import { useAsking } from './application.ts'

/** What a lasting answer covers, in the person's words. */
function covers([first]: readonly SettingsAddition[]): string {
  const value = first?.value
  const text =
    typeof value === 'string'
      ? value
      : String((value as { path?: unknown } | undefined)?.path ?? '')
  switch (first?.list[0]) {
    case 'folders':
      return typeof value === 'string'
        ? `read and change files in ${text}`
        : `read files in ${text}`
    case 'deniedFolders':
      return `anything in ${text}`
    case 'localServers':
    case 'deniedLocalServers':
      return `use the program ${text}`
    case 'programs':
    case 'deniedPrograms':
      return `use the tools of ${text}`
    case 'destinations':
      return `connect to ${text} from this computer`
    default:
      return text
  }
}

/** One request of an agent to this computer that its settings leave to the person (ADR 0048). */
export function Asked({ question }: { readonly question: Question | null }) {
  const { ask, asking } = useAsking()
  if (question === null) return null
  const answer = (given: 'once' | 'always' | 'not-now' | 'never') =>
    void ask({ do: 'answer', id: question.id, answer: given })
  const lasting = question.always.length > 0
  return (
    <main className="page">
      <Sheet
        from="on this computer"
        question="A Wicamarade asks to use this computer"
        actions={
          <>
            <Button
              label="Allow this time"
              variant="primary"
              disabled={asking !== null}
              onClick={() => answer('once')}
            />
            <Button label="Refuse" disabled={asking !== null} onClick={() => answer('not-now')} />
          </>
        }
      >
        <p className="asked">{question.summary}</p>
        {lasting && (
          <div className="lasting">
            <p>
              Or decide once and for all: <span className="asked">{covers(question.always)}</span>
            </p>
            <Button
              label="Always allow"
              variant="quiet"
              disabled={asking !== null}
              onClick={() => answer('always')}
            />
            <Button
              label="Always refuse"
              variant="quiet"
              disabled={asking !== null}
              onClick={() => answer('never')}
            />
          </div>
        )}
      </Sheet>
    </main>
  )
}
