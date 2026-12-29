// What the command line tells the person when something goes wrong or changes: a sentence that
// names the address or the file involved and the next step, never the internal name of a failure.

import type {
  ConnectionEvent,
  ListenFailure,
  PairingFailure,
  SettingsWriteFailure,
  StartFailure,
} from '../index.ts'
import type { SignInFailure } from './oauth-client/index.ts'

/** The cause of a failed request or file access, as a few words: its code, or its message. */
export function causeOf(cause: unknown): string {
  if (typeof cause === 'object' && cause !== null) {
    const { code, message } = cause as { code?: unknown; message?: unknown }
    if (typeof code === 'string' && code !== '') return code
    if (typeof message === 'string' && message !== '') return message
  }
  return String(cause)
}

const unreachable = (wica: string, cause: unknown, again: string) =>
  `Could not reach ${wica} (${causeOf(cause)}). Check the address and that the server runs, then run ${again} again.`

const notWica = (wica: string, status: number, what: string) =>
  `${wica} answered ${what} with status ${status}, which is not an answer of Wica: the server may be down, a proxy in front of it may not reach it, or the address may be wrong.`

export function pairingFailure(
  failure: PairingFailure | { readonly _tag: 'ApprovalRefused'; readonly status: number },
  wica: string,
  statePath: string,
  /** What the person does to pair again, such as `run wica pair <address> again`. */
  again: string,
): string {
  switch (failure._tag) {
    case 'WicaUnreachable':
      return `Could not reach ${wica} (${causeOf(failure.cause)}). Check the address and that the server runs, then ${again}.`
    case 'NotWica':
      return notWica(wica, failure.status, `the pairing request to ${failure.path}`)
    case 'WicaRefused':
      return `${wica} refused the pairing (${failure.message || `status ${failure.status}`}).`
    case 'SuiteUnavailable':
      return `${wica} asks for machine keys of the suite ${failure.suite}, which this wica cannot make. Update Wica on this computer, then ${again}.`
    case 'KeyStoreUnavailable':
      return `No key store could keep this machine's key (${causeOf(failure.cause)}).`
    case 'PairingExpired':
      return `The code expired before anyone approved it. To get a new code, ${again}.`
    case 'Cancelled':
      return `The pairing stopped, and ${wica} no longer accepts its code.`
    case 'StateUnwritable':
      return `${wica} approved this machine, but ${statePath} could not be written (${causeOf(failure.cause)}). Make its folder writable, then ${again}.`
    case 'ApprovalRefused':
      return `The local server refused to approve this machine (status ${failure.status}).`
  }
}

const STEPS: Record<string, string> = {
  register: 'the registration of the command line',
  token: 'the request for the tokens',
  refresh: 'the renewal of the tokens',
}

export function signInFailure(failure: SignInFailure, wica: string): string {
  const again = `wica login ${wica}`
  switch (failure._tag) {
    case 'WicaUnreachable':
      return unreachable(wica, failure.cause, again)
    case 'NotWica':
      return notWica(wica, failure.status, STEPS[failure.step] ?? failure.step)
    case 'WicaRefused':
      return `${wica} refused ${STEPS[failure.step] ?? failure.step} (${failure.error}). Run ${again} again.`
    case 'AccessDenied':
      if (failure.error === 'access_denied')
        return `The command line was refused in the browser, so it is not signed in to ${wica}.`
      if (failure.error === 'no_code')
        return `No code was pasted, so the command line is not signed in to ${wica}.`
      return `The browser came back without a sign-in (${failure.error}). Run ${again} again.`
    case 'Cancelled':
      return `The sign-in stopped; the command line is not signed in to ${wica}.`
    case 'TimedOut':
      return `No answer came from the browser within ${failure.afterMs >= 60_000 ? `${Math.round(failure.afterMs / 60_000)} minutes` : `${Math.round(failure.afterMs / 1000)} seconds`}, so the sign-in stopped. Run ${again} again, or ${again} --no-browser to allow it from a browser on another computer.`
  }
}

/** Why a machine did not start, with what to change. */
export function startFailure(
  failure:
    | StartFailure
    | { readonly _tag: 'StateUnreadable' | 'StateInvalid'; readonly path: string },
): string {
  switch (failure._tag) {
    case 'SettingsUnreadable':
      return `Could not read ${failure.path} (${causeOf(failure.cause)}).`
    case 'SettingsInvalid':
      return `${failure.path} is not valid: ${failure.problems.join('; ')}. Fix it, then start again.`
    case 'StateUnreadable':
      return `Could not read ${failure.path}.`
    case 'StateInvalid':
      return `${failure.path} is damaged: remove it, then pair this machine again.`
    case 'StateUnwritable':
      return `Could not write ${failure.path} (${causeOf(failure.cause)}).`
    case 'NotPaired':
      return 'This machine is not connected to a Wica yet.'
  }
}

/** Why the rule of an "always" answer is not in settings.json, which then holds this time only. */
export function settingsWriteFailure(failure: SettingsWriteFailure): string {
  const why =
    failure._tag === 'SettingsInvalid' ? failure.problems.join('; ') : causeOf(failure.cause)
  return `Could not add your answer to ${failure.path} (${why}): it holds this time only.`
}

/** Why editors cannot add their tools to a machine, which runs without them. */
export function listenFailure(failure: ListenFailure): string {
  const cannot = 'Editors cannot add their tools to this machine'
  switch (failure._tag) {
    case 'AttachSocketInUse':
      return `${cannot}: another machine of this computer takes them at ${failure.path}.`
    case 'AttachSocketFailed':
      return `${cannot}: ${failure.path} could not be opened (${causeOf(failure.cause)}).`
    case 'AttachPathUnsafe':
      return `${cannot}: ${failure.path} ${UNSAFE[failure.reason]}, so another account of this computer could reach or redirect it. Remove it or make it yours, then start again.`
  }
}

const UNSAFE: Record<Extract<ListenFailure, { _tag: 'AttachPathUnsafe' }>['reason'], string> = {
  symlink: 'is a symbolic link',
  'not-a-folder': 'is not a folder',
  'not-a-socket': 'is a file the machine did not leave',
  'other-owner': 'belongs to another account',
}

/** The folder of the machine's socket was open to other accounts, and now is not. */
export function attachFolderTightened(folder: string, previousMode: number): string {
  return `${folder} was open to other accounts of this computer (mode ${previousMode.toString(8).padStart(4, '0')}): it is now yours alone (mode 0700).`
}

const CLOSE_REASONS: Record<string, string> = {
  superseded: 'another copy of this machine connected',
  'heartbeat lost': 'the server stopped answering',
  'connection failed': 'the server could not be reached',
}

const CLOSE_CODES: Record<number, string> = {
  1001: 'the server went away',
  1006: 'the connection dropped',
  1011: 'the server failed',
  1012: 'the server restarted',
}

const REFUSALS: Record<string, string> = {
  'unknown-machine': 'it no longer knows this machine; pair it again',
  'update-machine':
    'this wica speaks only older versions of the machine protocol; update wica on this computer',
  'update-wica':
    "this wica speaks only newer versions of the machine protocol than the server's; update the server",
  'suite-unavailable': "it no longer accepts this machine's key suite; pair it again",
  'bad-signature': "this machine's key does not match the one it holds; pair it again",
}

const ROTATION_FAILURES: Record<string, string> = {
  NotConnected: 'the machine was not connected',
  SuiteUnavailable: 'this wica cannot make keys of the new suite',
  KeyUnavailable: 'the new key could not be kept',
  RotationRefused: 'the server refused the new key',
  StateUnwritable: 'state.json could not be written',
}

/** A delay in seconds, as `0.2 s` or `30 s`. */
export const seconds = (ms: number) => `${Number((ms / 1000).toFixed(1))} s`

/** The line a connection event of a machine prints, or `null` for none. */
export function connectionLine(event: ConnectionEvent, wica: string): string | null {
  switch (event.type) {
    case 'connected':
      return `Connected to ${wica}.`
    case 'disconnected': {
      const why =
        CLOSE_REASONS[event.reason] ||
        event.reason ||
        CLOSE_CODES[event.code] ||
        `the connection closed with code ${event.code}`
      return `Disconnected from ${wica}: ${why}. Trying again in ${seconds(event.retryInMs)}.`
    }
    case 'refused':
      return `${wica} refused this machine: ${REFUSALS[event.reason] ?? event.reason}.`
    case 'rotated':
      return `This machine now proves itself with a key of the suite ${event.suite}.`
    case 'rotation-failed':
      return `This machine keeps its key: the move to a new one failed (${ROTATION_FAILURES[event.failure._tag]}).`
  }
}
