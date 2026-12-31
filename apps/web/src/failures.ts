import { say } from './language/i18n.ts'
import type { ClientFailure, ModelSignInBack } from '@workers-intelligence-commons/wica-client'

/** Why an account could not be created, and what to do (ADR 0036). */
export const signUpClosed = () => say('failures:thisWicaCreatesAccountsOnInvitation')

/** What the person reads when an action failed, by the failure's tag. */
export function describe(failure: ClientFailure): string {
  switch (failure._tag) {
    case 'InvalidRequest':
      return say('failures:wicaRefusedWhatWasSentCheck')
    case 'Unauthenticated':
      return say('failures:youAreSignedOutSignIn')
    case 'Forbidden':
      return say('failures:youMayNotDoThis')
    case 'UnknownConversation':
      return say('failures:thisConversationDoesNotExistOr')
    case 'NotAnAgent':
      return say('failures:thisConversationHasNoWicamaradeGive')
    case 'HasAgent':
      return say('failures:thisConversationAlreadyHasAWicamarade')
    case 'InvalidName':
      return say('failures:giveANameOf1To')
    case 'RightsTooWide':
      return say('failures:aKeyCannotDoMoreThan')
    case 'NotFound':
      return say('failures:thisDoesNotExistAnyMore')
    case 'UnknownRequest':
      return say('failures:thisDoesNotWaitForYou')
    case 'UnknownMessage':
      return say('failures:thisMessageIsNoLongerIn')
    case 'UnknownBranch':
      return say('failures:thisVersionIsNoLongerIn')
    case 'UnknownNote':
      return say('failures:thisNoteIsNotThereAny')
    case 'UnknownThing':
      return say('failures:thisIsNotOnTheShelf')
    case 'ThingChanged':
      return say('failures:thisChangedMeanwhileTryAgain')
    case 'NoteChanged':
      return say('failures:thisNoteChangedMeanwhileOpenIt')
    case 'Changed':
      return say('failures:whatThisShowsHasChangedRead')
    case 'ProposalEnded':
      return say('failures:whatWasProposedChanged')
    case 'Working':
      return say('failures:itIsWorkingTryAgainOnce')
    case 'AgentStopped':
      return say('failures:itIsOnABreakResume')
    case 'TimerMoved':
      return say('failures:itsTimeHasJustChanged')
    case 'TooManyChecks':
      return say('failures:thisWicamaradeAlreadyWatchesForAs')
    case 'InvalidTimer':
    case 'InvalidLimit':
      return failure.reason ?? say('failures:wicaRefusedThisValue')
    case 'NotAMember':
      return say('failures:yourRoleInThisOrganizationDoes')
    case 'NotOffered':
      return failure.reason ?? say('failures:thisWicaDoesNotOfferThis')
    case 'OutdatedVersion':
      return failure.reason ?? say('failures:theTextChangedSinceYouRead')
    case 'UnknownOrganization':
      return say('failures:thisOrganizationDoesNotExist')
    case 'OrganizationExists':
      return say('failures:anOrganizationWithThisIdentifierExists')
    case 'LastOwner':
      return failure.reason ?? say('failures:theOrganizationNeedsAnotherOwnerFirst')
    case 'SignUpClosed':
      return signUpClosed()
    case 'LastAdministrator':
      return say('failures:thisWicaNeedsAnotherAdministratorFirst')
    case 'InvalidSetupToken':
      return failure.reason ?? say('failures:thisCodeIsNotValidOr')
    case 'DailyLimitReached':
      return failure.reason ?? say('failures:youSentYourMessagesOfThe')
    case 'UnknownConnector':
      return say('failures:thisToolDoesNotExistOr')
    case 'UnknownAccount':
      return say('failures:thisAccountIsNotOnThis')
    case 'LastAccount':
      return say('failures:aToolKeepsOneAccountAt')
    case 'UnknownCatalogEntry':
      return say('failures:wicaDoesNotKnowThisService')
    case 'NameTaken':
      return failure.reason === undefined
        ? say('failures:aToolWithThisNameExists')
        : say('failures:thisNameIsTakenChooseAnother', { reason: failure.reason })
    case 'UnknownFile':
      return say('failures:thisFileDoesNotExistAny')
    case 'FileTooLarge':
      return failure.reason ?? say('failures:thisFileIsLargerThanThis')
    case 'FilesFull':
      return failure.reason ?? say('failures:thisFileDoesNotFit')
    case 'NoVoice':
      return say('failures:nobodyConnectedAVoiceForThis')
    case 'VoiceFailed':
      return failure.reason ?? say('failures:theVoiceDidNotAnswerTry')
    case 'FilesApart':
      return failure.reason ?? say('failures:thisServerOfWicaCannotKeep')
    case 'UnknownSkill':
      return say('failures:thisSkillDoesNotExistOr')
    case 'UnknownDevice':
      return say('failures:thisDeviceDoesNotReceiveNotifications')
    case 'TestedJustNow':
      return say('failures:aTestWasSentJustNow')
    case 'UnknownConfirmation':
      return say('failures:thisConfirmationLinkIsUsedUp')
    case 'UnknownMachine':
      return failure.reason ?? say('failures:thisMachineDoesNotExistOr')
    case 'UnknownPairing':
      return say('failures:thisPairingDoesNotExistStart')
    case 'PairingClosed':
      return say('failures:thisPairingCodeExpiredOrWas')
    case 'SignInFailed':
      return say('failures:theServiceRefusedTheSignIn')
    case 'MachineUnreachable':
      return failure.reason ?? say('failures:theMachineThisGoesThroughCould')
    case 'SecretWithheld':
      return failure.reason ?? say('failures:wicaDoesNotSendThisKey')
    case 'UnknownProvider':
      return say('failures:thisProviderDoesNotExistOr')
    case 'KeyRefused':
      return failure.reason
        ? say('failures:theProviderRefusedThisKeyCheck', { reason: failure.reason })
        : say('failures:theProviderRefusedThisKeyCheck2')
    case 'ProviderUnreachable':
      return say('failures:wicaCouldNotReachTheProvider')
    case 'UnknownSignIn':
      return say('failures:thisSignInEndedStartIt')
    case 'UnknownButton':
      return say('failures:thisButtonIsNotThereAny')
    case 'TooManyButtons':
      return failure.reason ?? say('failures:youHaveAsManyButtonsAs')
    case 'UnknownBank':
      return say('failures:thisBankDoesNotExistAny')
    case 'UnknownServer':
      return say('failures:thisModelServerIsNotOn')
    case 'InTrash':
      return say('failures:thisConversationIsInTheTrash')
    case 'NotInTrash':
      return say('failures:onlyAConversationInTheTrash')
    case 'SignInAgain':
      return say('failures:signInAgainFirstSoThat')
    case 'UnknownPerson':
      return say('failures:noAccountOnThisWicaUses')
    case 'LastWayIn':
      return say('failures:nothingElseLetsYouInAdd')
    case 'WrongPassword':
      return failure.reason ?? say('failures:thisIsNotYourPassword')
    case 'PasskeyRefused':
      return failure.reason ?? say('failures:thisPasskeyDidNotWorkTry')
    case 'TooManyTries':
      return failure.reason ?? say('failures:tooManyWrongPasswordsWereTried')
    case 'PasswordRefused':
      return failure.reason ?? say('failures:chooseAnotherPassword')
    case 'SsoUnreachable':
      return say('failures:theServerThatSignsPeopleIn')
    case 'LinkEnded':
      return say('failures:thisLinkWasUsedAlreadyOr')
    case 'OtherPerson':
      return say('failures:thisLinkIsForAnotherAccount')
    case 'PersonDeactivated':
      return say('failures:thisAccountHasNoAccessTo')
    case 'EmailUnavailable':
      return say('failures:thisWicaCannotSendEmailsNow')
    case 'NotWorking':
      return failure.reason ?? say('failures:thisDoesNotWorkYetCheck')
    case 'StorageUnavailable':
      return say('failures:wicaCouldNotDoThisRight')
    case 'NetworkFailed':
      return say('failures:wicaDidNotAnswerCheckYour')
    case 'UnexpectedResponse':
      return say('failures:wicaAnsweredInAWayThis', { status: failure.status })
  }
}

/** What the person reads when a model sign-in is gone: it expired, or it was already used. */
export const signInGone = () => say('failures:thisSignInExpiredOrWas')

/** Why a sign-in to a model provider did not finish, and what to do, in daily words. */
type ReasonWords = { readonly why: string; readonly next: string }

/**
 * ChatGPT refuses the code of an account whose plan does not let other applications use it, and
 * says only `invalid_grant` when it does.
 */
const chatgptPlan = (): ReasonWords => ({
  why: say('failures:chatgptRefusedThisAccountMostOften'),
  next: say('failures:connectAnOpenaiApiKeyInstead'),
})

const CHATGPT_PLAN = /ChatGPT refused the code: invalid_grant/u

/**
 * The provider's library writes its reasons for programmers ("OAuth state mismatch", a status and
 * a body of JSON), so only a reason that already reads as a plain sentence is shown as it is.
 */
function reasonWords(reason: string): ReasonWords {
  if (CHATGPT_PLAN.test(reason)) return chatgptPlan()
  if (
    /state mismatch|invalid[ _]grant|invalid[ _]code|code[ _]verifier|authorization code/iu.test(
      reason,
    )
  )
    return {
      why: say('failures:theCodeDidNotMatchThis'),
      next: say('failures:copyTheWholeCodeAgainOr'),
    }
  if (/denied|cancel/iu.test(reason))
    return { why: say('failures:theSignInWasRefusedOn'), next: say('failures:startAgainToRetry') }
  if (/fetch failed|ENOTFOUND|ECONN|timed? ?out|network/iu.test(reason))
    return {
      why: say('failures:wicaCouldNotReachTheProvider2'),
      next: say('failures:checkTheConnectionThenStartAgain'),
    }
  const technical = /oauth|[{}[\]<>_]|\b[1-5]\d\d\b|https?:|token|pkce|undefined|null/iu.test(
    reason,
  )
  return technical || reason.trim() === ''
    ? { why: say('failures:theProviderDidNotAcceptThe'), next: say('failures:startAgain') }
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

const goBack = () => say('failures:goBackToWicaAndStart')

/**
 * What the page a provider sends the browser back to says about the sign-in: `back` is how it
 * ended, or `null` when Wica knows no sign-in with that state any more.
 */
export function signInBackWords(back: ModelSignInBack | null): SignInBackWords {
  const ended = {
    title: say('failures:thisSignInHasEnded'),
    said: say('failures:itEndedOrItWasAlready'),
    next: say('failures:goBackToWicaAndStart2'),
    failed: true,
  }
  if (back === null) return ended
  const name = back.provider.name
  const { end } = back
  if (end === null)
    return {
      title: say('failures:wicaIsStillFinishing'),
      said: say('failures:wicaReceivedSAnswerAndIs', { name }),
      next: say('failures:lookAtTheWicaWindowIt'),
      failed: false,
    }
  if (end.type === 'done')
    return {
      title: say('failures:isConnected', { name }),
      said: say('failures:wicaCanUseFromNowOn', { name }),
      next: say('failures:youCanCloseThisPageAnd'),
      failed: false,
    }
  if (end.code === 'expired')
    return { ...ended, said: say('failures:nothingCameBackFromTheProvider') }
  if (end.code === 'cancelled')
    return { ...ended, said: say('failures:theWicaWindowThatStartedIt') }
  if (/access_denied|^You did not allow/u.test(end.reason))
    return {
      title: say('failures:youDidNotConnect', { name }),
      said: say('failures:youRefusedOnSPageSo', { name }),
      next: say('failures:toConnectGoBackToWica', { name }),
      failed: true,
    }
  const words = reasonWords(end.reason)
  return {
    title: say('failures:isNotConnected', { name }),
    said: words.why,
    next: CHATGPT_PLAN.test(end.reason) ? say('failures:inWicaConnectAnOpenaiApi') : goBack(),
    failed: true,
  }
}
