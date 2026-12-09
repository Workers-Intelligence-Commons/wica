import type { ClientFailure } from '@workers-intelligence-commons/wica-client'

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
    case 'UnknownMessage':
      return 'This message is no longer in the conversation.'
    case 'AgentStopped':
      return 'This conversation is stopped. Start it again first.'
    case 'InvalidTimer':
    case 'InvalidLimit':
      return failure.reason ?? 'Wica refused this value.'
    case 'NotAMember':
      return 'You are not a member of this organization.'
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
    case 'UnknownSkill':
      return 'This skill does not exist, or you may not see it.'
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
    case 'UnknownProvider':
      return 'This provider does not exist, or cannot be connected this way.'
    case 'KeyRefused':
      return `The provider refused this key${failure.reason ? `: ${failure.reason}` : '.'} Check it and try again.`
    case 'ProviderUnreachable':
      return 'Wica could not reach the provider to check this key, so it did not keep it. Try again in a moment.'
    case 'UnknownSignIn':
      return 'This sign-in ended. Start it again.'
    case 'InTrash':
      return 'This conversation is in the trash. Restore it to write in it again.'
    case 'NotInTrash':
      return 'Only a conversation in the trash can be erased. Delete it first.'
    case 'SignInAgain':
      return 'Sign in again, then delete your account within 5 minutes.'
    case 'UnknownPerson':
      return 'No account on this Wica uses this address.'
    case 'AmbiguousEmail':
      return 'Several accounts use this address. Pick the person from the list instead.'
    case 'LastIdentity':
      return 'This is your only way to sign in. Add another one before you remove it.'
    case 'StorageUnavailable':
      return 'Wica could not do this right now. Try again in a moment.'
    case 'NetworkFailed':
      return 'Wica did not answer. Check your connection.'
    case 'UnexpectedResponse':
      return `Wica answered in a way this page does not understand (status ${failure.status}).`
  }
}

/**
 * Why a sign-in to a model provider did not finish, in daily words. The provider's library writes
 * its reasons for programmers ("OAuth state mismatch", a status and a body of JSON), so only a
 * reason that already reads as a plain sentence is shown as it is.
 */
export function signInReason(reason: string): string {
  if (
    /state mismatch|invalid[ _]grant|invalid[ _]code|code[ _]verifier|authorization code/iu.test(
      reason,
    )
  )
    return 'The code did not match this sign-in. Copy the whole code again, or start again.'
  if (/denied|cancel/iu.test(reason))
    return 'The sign-in was refused on the provider’s page. Start again to retry.'
  if (/fetch failed|ENOTFOUND|ECONN|timed? ?out|network/iu.test(reason))
    return 'Wica could not reach the provider. Check the connection, then start again.'
  const technical = /oauth|[{}[\]<>_]|\b[1-5]\d\d\b|https?:|token|pkce|undefined|null/iu.test(
    reason,
  )
  return technical || reason.trim() === ''
    ? 'The provider did not accept the sign-in. Start again.'
    : reason
}
