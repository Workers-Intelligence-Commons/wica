import type { ClientFailure } from '@workers-intelligence-commons/wica-hub-client'

/** What the person reads when an action failed, by the failure's tag. */
export function describe(failure: ClientFailure): string {
  switch (failure._tag) {
    case 'InvalidRequest':
      return 'The hub refused what was sent: check the fields.'
    case 'Unauthenticated':
      return 'You are signed out. Sign in again.'
    case 'Forbidden':
      return 'You may not do this.'
    case 'UnknownAgent':
      return 'This agent does not exist, or is not yours.'
    case 'NotAnAgent':
      return 'This is a loose thread: make it an agent first.'
    case 'AgentStopped':
      return 'This agent is stopped. Start it again first.'
    case 'InvalidTimer':
    case 'InvalidLimit':
      return failure.reason ?? 'The hub refused this value.'
    case 'NotAMember':
      return 'You are not a member of this organization.'
    case 'AlreadyPromoted':
      return 'This loose thread is already an agent.'
    case 'NotOffered':
      return failure.reason ?? 'This hub does not offer this.'
    case 'OutdatedVersion':
      return failure.reason ?? 'The text changed since you read it.'
    case 'UnknownOrganization':
      return 'This organization does not exist.'
    case 'OrganizationExists':
      return 'An organization with this identifier exists already.'
    case 'LastOwner':
      return failure.reason ?? 'The organization needs another owner first.'
    case 'DailyLimitReached':
      return failure.reason ?? 'You sent your messages of the day. Come back tomorrow, or sign in.'
    case 'UnknownConnector':
      return 'This Connector does not exist, or you may not see it.'
    case 'NameTaken':
      return 'A Connector with this name exists already. Choose another name.'
    case 'UnknownConfirmation':
      return 'This confirmation link is used up or was replaced. Add the address again.'
    case 'UnknownMachine':
      return failure.reason ?? 'This machine does not exist, or is not yours.'
    case 'UnknownPairing':
      return 'This pairing does not exist. Start it again from the machine.'
    case 'PairingClosed':
      return 'This pairing code expired or was used. Start the pairing again from the machine.'
    case 'SignInFailed':
      return "The server's sign-in refused the hub, or answered in a way the hub cannot follow."
    case 'StorageUnavailable':
      return 'The hub cannot reach its storage now. Try again in a moment.'
    case 'NetworkFailed':
      return 'The hub did not answer. Check your connection.'
    case 'UnexpectedResponse':
      return `The hub answered in a way this page does not understand (status ${failure.status}).`
  }
}
