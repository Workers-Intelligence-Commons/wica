import type { ClientFailure, ModelSignInBack } from '@workers-intelligence-commons/wica-client'

/** Why an account could not be created, and what to do (ADR 0036). */
export const SIGN_UP_CLOSED =
  'This Wica creates accounts on invitation. Ask its administrator to invite your address.'

/** What the person reads when an action failed, by the failure's tag. */
export function describe(failure: ClientFailure): string {
  switch (failure._tag) {
    case 'InvalidRequest':
      return 'Wica refused what was sent: check the fields.'
    case 'Unauthenticated':
      return 'You are signed out. Sign in again.'
    case 'Forbidden':
      return 'You may not do this.'
    case 'UnknownConversation':
      return 'This conversation does not exist, or is not yours.'
    case 'NotAnAgent':
      return 'This conversation has no Wicamarade: give it one first.'
    case 'HasAgent':
      return 'This conversation already has a Wicamarade.'
    case 'InvalidName':
      return 'Give a name of 1 to 100 characters.'
    case 'RightsTooWide':
      return 'A key cannot do more than you can.'
    case 'NotFound':
      return 'This does not exist any more.'
    case 'UnknownRequest':
      return 'This does not wait for you any more.'
    case 'UnknownMessage':
      return 'This message is no longer in the conversation.'
    case 'UnknownBranch':
      return 'This version is no longer in the conversation.'
    case 'UnknownNote':
      return 'This note is not there any more.'
    case 'UnknownThing':
      return 'This is not on the shelf any more.'
    case 'ThingChanged':
      return 'This changed meanwhile. Try again.'
    case 'NoteChanged':
      return 'This note changed meanwhile. Open it again to see the new text.'
    case 'Changed':
      return 'What this shows has changed. Read it again before you answer.'
    case 'Working':
      return 'It is working. Try again once it is done.'
    case 'AgentStopped':
      return 'It is on a break. Resume it first.'
    case 'TimerMoved':
      return 'Its time has just changed.'
    case 'TooManyChecks':
      return 'This Wicamarade already watches for as many things as it can. Stop one of them, then try again.'
    case 'InvalidTimer':
    case 'InvalidLimit':
      return failure.reason ?? 'Wica refused this value.'
    case 'NotAMember':
      return 'Your role in this organization does not allow this. Ask one of its admins to change it.'
    case 'NotOffered':
      return failure.reason ?? 'This Wica does not offer this.'
    case 'OutdatedVersion':
      return failure.reason ?? 'The text changed since you read it.'
    case 'UnknownOrganization':
      return 'This organization does not exist.'
    case 'OrganizationExists':
      return 'An organization with this identifier exists already.'
    case 'LastOwner':
      return failure.reason ?? 'The organization needs another owner first.'
    case 'SignUpClosed':
      return SIGN_UP_CLOSED
    case 'LastAdministrator':
      return 'This Wica needs another administrator first. Make someone else an administrator, then try again.'
    case 'InvalidSetupToken':
      return failure.reason ?? 'This code is not valid, or it was used already.'
    case 'DailyLimitReached':
      return failure.reason ?? 'You sent your messages of the day. Come back tomorrow, or sign in.'
    case 'UnknownConnector':
      return 'This tool does not exist, or you may not see it.'
    case 'UnknownAccount':
      return 'This account is not on this tool any more.'
    case 'LastAccount':
      return 'A tool keeps one account at least. Remove the tool instead.'
    case 'UnknownCatalogEntry':
      return 'Wica does not know this service.'
    case 'NameTaken':
      return failure.reason === undefined
        ? 'A tool with this name exists already. Choose another name.'
        : `This name is taken: ${failure.reason} Choose another one.`
    case 'UnknownFile':
      return 'This file does not exist any more, or is not yours.'
    case 'FileTooLarge':
      return failure.reason ?? 'This file is larger than this Wica keeps.'
    case 'NoVoice':
      return 'Nobody connected a voice for this conversation.'
    case 'VoiceFailed':
      return failure.reason ?? 'The voice did not answer. Try again.'
    case 'FilesApart':
      return failure.reason ?? 'This server of Wica cannot keep files now. Tell who runs this Wica.'
    case 'UnknownSkill':
      return 'This skill does not exist, or you may not see it.'
    case 'UnknownDevice':
      return 'This device does not receive notifications any more. Reload the page.'
    case 'TestedJustNow':
      return 'A test was sent just now. Try again in ten seconds.'
    case 'UnknownConfirmation':
      return 'This confirmation link is used up or was replaced. Add the address again.'
    case 'UnknownMachine':
      return failure.reason ?? 'This machine does not exist, or is not yours.'
    case 'UnknownPairing':
      return 'This pairing does not exist. Start it again from the machine.'
    case 'PairingClosed':
      return 'This pairing code expired or was used. Start the pairing again from the machine.'
    case 'SignInFailed':
      return "The service refused the sign-in. Try again, or check the account on the service's side."
    case 'MachineUnreachable':
      return failure.reason ?? 'The machine this goes through could not reach the service.'
    case 'SecretWithheld':
      return (
        failure.reason ??
        'Wica does not send this key or sign-in through this machine, because the person whose machine it is does not manage it.'
      )
    case 'UnknownProvider':
      return 'This provider does not exist, or cannot be connected this way.'
    case 'KeyRefused':
      return `The provider refused this key${failure.reason ? `: ${failure.reason}` : '.'} Check it and try again.`
    case 'ProviderUnreachable':
      return 'Wica could not reach the provider to check this key, so it did not keep it. Try again in a moment.'
    case 'UnknownSignIn':
      return 'This sign-in ended. Start it again.'
    case 'UnknownButton':
      return 'This button is not there any more.'
    case 'TooManyButtons':
      return failure.reason ?? 'You have as many buttons as Wica keeps. Remove one first.'
    case 'UnknownBank':
      return 'This bank does not exist any more, or is not open to you.'
    case 'UnknownServer':
      return 'This model server is not on this Wica any more.'
    case 'InTrash':
      return 'This conversation is in the trash. Restore it to write in it again.'
    case 'NotInTrash':
      return 'Only a conversation in the trash can be erased. Delete it first.'
    case 'SignInAgain':
      return 'Sign in again first, so that Wica knows it is you.'
    case 'UnknownPerson':
      return 'No account on this Wica uses this address.'
    case 'LastWayIn':
      return 'Nothing else lets you in. Add another way first, then remove this one.'
    case 'WrongPassword':
      return failure.reason ?? 'This is not your password.'
    case 'PasskeyRefused':
      return failure.reason ?? 'This passkey did not work. Try again, or come in another way.'
    case 'TooManyTries':
      return failure.reason ?? 'Too many wrong passwords were tried. Wait a few minutes.'
    case 'PasswordRefused':
      return failure.reason ?? 'Choose another password.'
    case 'SsoUnreachable':
      return 'The server that signs people in does not answer. Try again in a moment, or tell your administrator.'
    case 'LinkEnded':
      return 'This link was used already, or it is too old.'
    case 'OtherPerson':
      return 'This link is for another account than the one signed in here.'
    case 'PersonDeactivated':
      return 'This account has no access to this Wica any more. Ask an administrator of this Wica.'
    case 'EmailUnavailable':
      return 'This Wica cannot send emails now. Try again later, or tell its administrator.'
    case 'NotWorking':
      return failure.reason ?? 'This does not work yet: check what you typed.'
    case 'StorageUnavailable':
      return 'Wica could not do this right now. Try again in a moment.'
    case 'NetworkFailed':
      return 'Wica did not answer. Check your connection.'
    case 'UnexpectedResponse':
      return `Wica answered in a way this page does not understand (status ${failure.status}).`
  }
}

/** What the person reads when a model sign-in is gone: it expired, or it was already used. */
export const SIGN_IN_GONE = 'This sign-in expired or was already used. Start it again.'

/** Why a sign-in to a model provider did not finish, and what to do, in daily words. */
type ReasonWords = { readonly why: string; readonly next: string }

/**
 * ChatGPT refuses the code of an account whose plan does not let other applications use it, and
 * says only `invalid_grant` when it does.
 */
const CHATGPT_PLAN: ReasonWords = {
  why: 'ChatGPT refused this account. Most often, it has no paid ChatGPT plan that lets other apps use it.',
  next: 'Connect an OpenAI API key instead, or sign in with an account on such a plan.',
}

/**
 * The provider's library writes its reasons for programmers ("OAuth state mismatch", a status and
 * a body of JSON), so only a reason that already reads as a plain sentence is shown as it is.
 */
function reasonWords(reason: string): ReasonWords {
  if (/ChatGPT refused the code: invalid_grant/u.test(reason)) return CHATGPT_PLAN
  if (
    /state mismatch|invalid[ _]grant|invalid[ _]code|code[ _]verifier|authorization code/iu.test(
      reason,
    )
  )
    return {
      why: 'The code did not match this sign-in.',
      next: 'Copy the whole code again, or start again.',
    }
  if (/denied|cancel/iu.test(reason))
    return { why: 'The sign-in was refused on the provider’s page.', next: 'Start again to retry.' }
  if (/fetch failed|ENOTFOUND|ECONN|timed? ?out|network/iu.test(reason))
    return {
      why: 'Wica could not reach the provider.',
      next: 'Check the connection, then start again.',
    }
  const technical = /oauth|[{}[\]<>_]|\b[1-5]\d\d\b|https?:|token|pkce|undefined|null/iu.test(
    reason,
  )
  return technical || reason.trim() === ''
    ? { why: 'The provider did not accept the sign-in.', next: 'Start again.' }
    : { why: reason, next: '' }
}

/** Why a sign-in to a model provider did not finish, and what to do, as the Wica window says it. */
export function signInReason(reason: string): string {
  const { why, next } = reasonWords(reason)
  return next === '' ? why : `${why} ${next}`
}

/** What the page the browser comes back to says, as a heading and the lines under it. */
export type SignInBackWords = {
  readonly title: string
  readonly said: string
  readonly next: string
  /** Whether it went wrong, which the page shows as an error that blocks. */
  readonly failed: boolean
}

const GO_BACK = 'Go back to Wica and start the sign-in again.'

/**
 * What the page a provider sends the browser back to says about the sign-in: `back` is how it
 * ended, or `null` when Wica knows no sign-in with that state any more.
 */
export function signInBackWords(back: ModelSignInBack | null): SignInBackWords {
  const ended = {
    title: 'This sign-in has ended',
    said: 'It ended, or it was already finished, so this page has nothing more to do.',
    next: 'Go back to Wica and start it again.',
    failed: true,
  }
  if (back === null) return ended
  const name = back.provider.name
  const { end } = back
  if (end === null)
    return {
      title: 'Wica is still finishing',
      said: `Wica received ${name}’s answer and is still finishing the sign-in.`,
      next: 'Look at the Wica window: it says when the sign-in is done.',
      failed: false,
    }
  if (end.type === 'done')
    return {
      title: `${name} is connected`,
      said: `Wica can use ${name} from now on.`,
      next: 'You can close this page and go back to Wica.',
      failed: false,
    }
  if (end.code === 'expired')
    return { ...ended, said: 'Nothing came back from the provider in time.' }
  if (end.code === 'cancelled')
    return { ...ended, said: 'The Wica window that started it was closed or left.' }
  if (/access_denied|^You did not allow/u.test(end.reason))
    return {
      title: `You did not connect ${name}`,
      said: `You refused on ${name}’s page, so Wica keeps nothing.`,
      next: `To connect ${name}, go back to Wica and start the sign-in again.`,
      failed: true,
    }
  const words = reasonWords(end.reason)
  return {
    title: `${name} is not connected`,
    said: words.why,
    next:
      words === CHATGPT_PLAN
        ? 'In Wica, connect an OpenAI API key instead, or sign in with an account on such a plan.'
        : GO_BACK,
    failed: true,
  }
}
