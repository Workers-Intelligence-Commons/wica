import { Button, Question as Sheet } from '@workers-intelligence-commons/components'
import type { SettingsAddition } from '@workers-intelligence-commons/wica-machine'
import type { Question } from '../engine/port.ts'
import { useAsking } from './application.ts'
import { Around, HERE, say } from './words.tsx'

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
        ? say('desktop', 'coversChange', { path: text })
        : say('desktop', 'coversRead', { path: text })
    case 'deniedFolders':
      return say('desktop', 'coversAnything', { path: text })
    case 'localServers':
    case 'deniedLocalServers':
      return say('desktop', 'coversProgram', { name: text })
    case 'programs':
    case 'deniedPrograms':
      return say('desktop', 'coversTools', { name: text })
    case 'destinations':
      return say('desktop', 'coversConnect', { address: text })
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
        from={say('desktop', 'askedFrom')}
        question={say('desktop', 'askedTitle')}
        actions={
          <>
            <Button
              label={say('desktop', 'allowOnce')}
              variant="primary"
              disabled={asking !== null}
              onClick={() => answer('once')}
            />
            <Button
              label={say('desktop', 'refuse')}
              disabled={asking !== null}
              onClick={() => answer('not-now')}
            />
          </>
        }
      >
        <p className="asked">{question.summary}</p>
        {lasting && (
          <div className="lasting">
            <p>
              <Around text={say('desktop', 'onceAndForAll', { what: HERE })}>
                <span className="asked">{covers(question.always)}</span>
              </Around>
            </p>
            <Button
              label={say('desktop', 'allowAlways')}
              variant="quiet"
              disabled={asking !== null}
              onClick={() => answer('always')}
            />
            <Button
              label={say('desktop', 'refuseAlways')}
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
