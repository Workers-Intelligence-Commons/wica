import {
  Button,
  Notice,
  PageTitle,
  Picker,
  SectionHeading,
  Switch,
} from '@workers-intelligence-commons/components'
import type { AppState } from '../bridge.ts'
import type { EngineFailure } from '../engine/port.ts'
import { useAsking } from './application.ts'
import { Around, HERE, say } from './words.tsx'

function why(failure: EngineFailure): string {
  switch (failure._tag) {
    case 'OtherRuns':
      return say('desktop', 'otherRuns')
    case 'DatabaseInUse':
      return say('desktop', 'databaseInUse')
    case 'DatabaseNewer':
      return say('desktop', 'databaseNewer')
    case 'CopyFailed':
      return say('desktop', 'copyFailed', { folder: failure.folder })
  }
}

/** Where Wica is, and how this computer stands with it. */
function Place({ state }: { readonly state: AppState }) {
  const { ask, asking } = useAsking()
  const { chosen, link, status } = state
  if (chosen === null) return null
  const host = chosen.kind === 'elsewhere' ? new URL(chosen.page).host : null
  return (
    <>
      {status.state === 'failed' && (
        <Notice title={say('desktop', 'stoppedTitle')}>{why(status.failure)}</Notice>
      )}
      <p>
        {host === null
          ? say('desktop', 'runsHere', { computer: state.computer })
          : say('desktop', 'runsAt', { host })}
      </p>
      {host !== null && link.state === 'connected' && (
        <p>{say('desktop', 'reachedAs', { computer: state.computer })}</p>
      )}
      {(link.state === 'disconnected' || link.state === 'connecting') &&
        status.state === 'running' && (
          <p role="status">
            {link.state === 'connecting' ? say('desktop', 'connecting') : link.why}
          </p>
        )}
      {link.state === 'unpaired' && (
        <>
          <p>{say('desktop', 'notYet')}</p>
          {link.why !== null && <p role="status">{link.why}</p>}
          <Button
            label={say('desktop', 'connect')}
            variant="primary"
            busy={asking === 'pair'}
            onClick={() => void ask({ do: 'pair' })}
          />
        </>
      )}
      {link.state === 'code' && (
        <p role="status">
          <Around text={say('desktop', 'accept', { code: HERE })}>
            <code>{link.code}</code>
          </Around>
        </p>
      )}
      {state.copy !== null && (
        <p>
          <Around text={say('desktop', 'copyKept', { path: HERE })}>
            <code>{state.copy}</code>
          </Around>
        </p>
      )}
    </>
  )
}

/** What the Wicamarades may use of this computer. */
function Offered({ state }: { readonly state: AppState }) {
  const { ask, asking, problem } = useAsking()
  const { offer } = state
  if (offer === null) return null
  return (
    <section>
      <SectionHeading>{say('desktop', 'usedHere')}</SectionHeading>
      {offer.folders.length === 0 ? (
        <p>{say('desktop', 'noFolder')}</p>
      ) : (
        <ul className="folders">
          {offer.folders.map(({ path, write }) => (
            <li key={path}>
              <span>
                <Around
                  text={say('desktop', write ? 'folderChange' : 'folderRead', { path: HERE })}
                >
                  <code>{path}</code>
                </Around>
              </span>
              <Button
                label={say('desktop', 'close')}
                variant="quiet"
                aria-label={say('desktop', 'closeOne', { path })}
                disabled={asking !== null}
                onClick={() => void ask({ do: 'close-folder', path })}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <Button
          label={say('desktop', 'addRead')}
          title={say('desktop', 'addReadHint')}
          disabled={asking !== null}
          onClick={() => void ask({ do: 'open-folder', write: false })}
        />
        <Button
          label={say('desktop', 'addChange')}
          title={say('desktop', 'addChangeHint')}
          disabled={asking !== null}
          onClick={() => void ask({ do: 'open-folder', write: true })}
        />
      </div>
      {problem !== null && <p role="alert">{problem}</p>}
      <Switch
        label={say('desktop', 'commands')}
        hint={
          offer.account === null
            ? say('desktop', 'commandsHintUnknown')
            : say('desktop', 'commandsHint', { account: offer.account })
        }
        checked={offer.shell}
        disabled={asking !== null || offer.account === null}
        onChange={(event) => void ask({ do: 'shell', open: event.target.checked })}
      />
    </section>
  )
}

const USES = [
  { use: 'none', label: 'useNone', hint: 'useNoneHint' },
  { use: 'apps', label: 'useSome', hint: 'useSomeHint' },
  { use: 'all', label: 'useAll', hint: 'useAllHint' },
] as const

/** Whether the Wicamarades click and write in the applications of this computer. */
function UseComputer({ state }: { readonly state: AppState }) {
  const { ask, asking, problem } = useAsking()
  const { offer, applications } = state
  if (offer === null || !state.usesApplications) return null
  const { use, apps } = offer.computer
  const nameOf = (id: string) => applications?.find((it) => it.id === id)?.name ?? id
  const others = (applications ?? []).filter(({ id }) => !apps.includes(id))
  return (
    <section>
      <SectionHeading>{say('desktop', 'computerTitle')}</SectionHeading>
      <fieldset className="uses" disabled={asking !== null}>
        <legend>{say('desktop', 'computerAsk')}</legend>
        {USES.map((it) => (
          <label key={it.use}>
            <input
              type="radio"
              name="use"
              aria-label={say('desktop', it.label)}
              aria-describedby={`use-${it.use}`}
              checked={use === it.use}
              onChange={() => void ask({ do: 'use-computer', use: it.use })}
            />
            <span>
              <strong>{say('desktop', it.label)}</strong>
              <span id={`use-${it.use}`}>{say('desktop', it.hint)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {use === 'apps' && (
        <>
          {apps.length === 0 ? (
            <p role="status">{say('desktop', 'chooseOne')}</p>
          ) : (
            <ul className="folders">
              {apps.map((id) => (
                <li key={id}>
                  <span title={id}>{nameOf(id)}</span>
                  <Button
                    label={say('desktop', 'remove')}
                    variant="quiet"
                    aria-label={say('desktop', 'removeOne', { name: nameOf(id) })}
                    disabled={asking !== null}
                    onClick={() => void ask({ do: 'refuse-application', id })}
                  />
                </li>
              ))}
            </ul>
          )}
          {applications === null ? (
            <Button
              label={say('desktop', 'addApplication')}
              disabled={asking !== null}
              onClick={() => void ask({ do: 'pick-application' })}
            />
          ) : (
            <Picker
              label={say('desktop', 'addApplication')}
              placeholder={say('desktop', 'addApplication')}
              options={others.map(({ id, name }) => ({ value: id, label: name }))}
              value={null}
              disabled={asking !== null || others.length === 0}
              onChange={(id) => void ask({ do: 'allow-application', id })}
            />
          )}
          {applications !== null && <p>{say('desktop', 'notInList')}</p>}
        </>
      )}
      {problem !== null && <p role="alert">{problem}</p>}
    </section>
  )
}

/** Whether the Wica elsewhere may use the microphone, once it asked. */
function Dictation({ microphone }: { readonly microphone: AppState['microphone'] }) {
  const { ask, asking } = useAsking()
  if (microphone === null || microphone.allowed === null) return null
  const { from, allowed } = microphone
  return (
    <section>
      <SectionHeading>{say('desktop', 'dictation')}</SectionHeading>
      <Switch
        label={say('desktop', 'dictationAllow')}
        hint={say('desktop', 'dictationHint', { address: from })}
        checked={allowed}
        disabled={asking !== null}
        onChange={(event) => void ask({ do: 'microphone', from, allow: event.target.checked })}
      />
    </section>
  )
}

export function Settings({ state }: { readonly state: AppState }) {
  const { ask } = useAsking()
  return (
    <main className="page">
      <PageTitle text={say('desktop', 'hereTitle')} />
      <section>
        <Place state={state} />
        <div className="actions">
          <Button
            label={say('desktop', 'openWica')}
            onClick={() => void ask({ do: 'open-wica' })}
          />
          <Button
            label={say('desktop', 'chooseAnother')}
            variant="quiet"
            onClick={() => void ask({ do: 'show-choice' })}
          />
        </div>
      </section>
      <Offered state={state} />
      <UseComputer state={state} />
      <Dictation microphone={state.microphone} />
      <section>
        <SectionHeading>{say('desktop', 'whenRuns')}</SectionHeading>
        <Switch
          label={say('desktop', 'startWith')}
          hint={say('desktop', 'startWithHint')}
          checked={state.startsWithComputer}
          onChange={(event) => void ask({ do: 'start-with-computer', on: event.target.checked })}
        />
      </section>
      <p className="version">Wica {state.version}</p>
    </main>
  )
}
