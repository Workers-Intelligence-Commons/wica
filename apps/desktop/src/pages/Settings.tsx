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

function why(failure: EngineFailure): string {
  switch (failure._tag) {
    case 'OtherRuns':
      return 'The wica command already runs on this computer. Stop it, then open Wica again.'
    case 'DatabaseInUse':
      return 'Another program has the conversations of this computer open, such as an earlier Wica. Stop it, then open Wica again.'
    case 'DatabaseNewer':
      return 'A later version of Wica wrote the conversations of this computer. Update this application to open them.'
    case 'CopyFailed':
      return `Wica makes a copy of your conversations before it changes how they are kept, and could not write it in ${failure.folder}. Nothing was changed. Check that the disk has room, then open Wica again.`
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
      {status.state === 'failed' && <Notice title="wica is stopped">{why(status.failure)}</Notice>}
      <p>
        {host === null
          ? `Your Wica runs on this computer, ${state.computer}.`
          : `Your Wica is at ${host}.`}
      </p>
      {host !== null && link.state === 'connected' && (
        <p>Your Wicamarades reach this computer under the name {state.computer}.</p>
      )}
      {(link.state === 'disconnected' || link.state === 'connecting') &&
        status.state === 'running' && (
          <p role="status">
            {link.state === 'connecting' ? 'Wica connects to this computer.' : link.why}
          </p>
        )}
      {link.state === 'unpaired' && (
        <>
          <p>
            Your Wicamarades cannot use this computer yet. Connect it, then accept it in the window
            of Wica.
          </p>
          {link.why !== null && <p role="status">{link.why}</p>}
          <Button
            label="Connect this computer"
            variant="primary"
            busy={asking === 'pair'}
            onClick={() => void ask({ do: 'pair' })}
          />
        </>
      )}
      {link.state === 'code' && (
        <p role="status">
          Accept this computer in the window of Wica. Its code there is <code>{link.code}</code>.
        </p>
      )}
      {state.copy !== null && (
        <p>
          A copy of your conversations as they were before this version is in{' '}
          <code>{state.copy}</code>.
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
      <SectionHeading>What your Wicamarades use here</SectionHeading>
      {offer.folders.length === 0 ? (
        <p>No folder of this computer is open to them.</p>
      ) : (
        <ul className="folders">
          {offer.folders.map(({ path, write }) => (
            <li key={path}>
              <span>
                <code>{path}</code> {write ? 'to read and change' : 'to read'}
              </span>
              <Button
                label="Close"
                variant="quiet"
                aria-label={`Close ${path}`}
                disabled={asking !== null}
                onClick={() => void ask({ do: 'close-folder', path })}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <Button
          label="Folder to read"
          title="Choose a folder they read, without changing it"
          disabled={asking !== null}
          onClick={() => void ask({ do: 'open-folder', write: false })}
        />
        <Button
          label="Folder to change"
          title="Choose a folder where they read, change and delete files"
          disabled={asking !== null}
          onClick={() => void ask({ do: 'open-folder', write: true })}
        />
      </div>
      {problem !== null && <p role="alert">{problem}</p>}
      <Switch
        label="Let them run commands"
        hint={`They can then do all that the account ${offer.account ?? 'of this session'} can: read, change or delete any of its files, those of Wica included.`}
        checked={offer.shell}
        disabled={asking !== null || offer.account === null}
        onChange={(event) => void ask({ do: 'shell', open: event.target.checked })}
      />
    </section>
  )
}

const USES = [
  { use: 'none', label: 'No', hint: 'They see none of your windows.' },
  {
    use: 'apps',
    label: 'Only these applications',
    hint: 'They see the windows of these applications, click and write in them, and can open them. With a file manager or a terminal, that is all of your files.',
  },
  {
    use: 'all',
    label: 'All of them, without asking me',
    hint: 'They act as you in every application, on any account you are signed in to. A page or a message they read there may try to mislead them. Only the windows of Wica stay out of their reach.',
  },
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
      <SectionHeading>Use this computer</SectionHeading>
      <fieldset className="uses" disabled={asking !== null}>
        <legend>May your Wicamarades use its applications, as you do with a mouse?</legend>
        {USES.map((it) => (
          <label key={it.use}>
            <input
              type="radio"
              name="use"
              aria-label={it.label}
              aria-describedby={`use-${it.use}`}
              checked={use === it.use}
              onChange={() => void ask({ do: 'use-computer', use: it.use })}
            />
            <span>
              <strong>{it.label}</strong>
              <span id={`use-${it.use}`}>{it.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {use === 'apps' && (
        <>
          {apps.length === 0 ? (
            <p role="status">Choose at least one: until then they use none.</p>
          ) : (
            <ul className="folders">
              {apps.map((id) => (
                <li key={id}>
                  <span title={id}>{nameOf(id)}</span>
                  <Button
                    label="Remove"
                    variant="quiet"
                    aria-label={`Remove ${nameOf(id)}`}
                    disabled={asking !== null}
                    onClick={() => void ask({ do: 'refuse-application', id })}
                  />
                </li>
              ))}
            </ul>
          )}
          {applications === null ? (
            <Button
              label="Add an application"
              disabled={asking !== null}
              onClick={() => void ask({ do: 'pick-application' })}
            />
          ) : (
            <Picker
              label="Add an application"
              placeholder="Add an application"
              options={others.map(({ id, name }) => ({ value: id, label: name }))}
              value={null}
              disabled={asking !== null || others.length === 0}
              onChange={(id) => void ask({ do: 'allow-application', id })}
            />
          )}
          {applications !== null && (
            <p>An application that is not in the list cannot be allowed alone.</p>
          )}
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
      <SectionHeading>Dictation</SectionHeading>
      <Switch
        label="Let this Wica use the microphone"
        hint={`${from} listens while you dictate a message. Off, you cannot dictate there.`}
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
      <PageTitle text="This computer" />
      <section>
        <Place state={state} />
        <div className="actions">
          <Button label="Open Wica" onClick={() => void ask({ do: 'open-wica' })} />
          <Button
            label="Choose another Wica"
            variant="quiet"
            onClick={() => void ask({ do: 'show-choice' })}
          />
        </div>
      </section>
      <Offered state={state} />
      <UseComputer state={state} />
      <Dictation microphone={state.microphone} />
      <section>
        <SectionHeading>When Wica runs</SectionHeading>
        <Switch
          label="Start with the computer"
          hint="Wica starts without a window, and its icon shows near the clock. Off, your reminders ring only after you open it."
          checked={state.startsWithComputer}
          onChange={(event) => void ask({ do: 'start-with-computer', on: event.target.checked })}
        />
      </section>
      <p className="version">Wica {state.version}</p>
    </main>
  )
}
