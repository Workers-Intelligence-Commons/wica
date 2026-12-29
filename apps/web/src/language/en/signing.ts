// Coming in, and what lets a person in.

export const signing = {
  // The fields of the forms, and what they lack.
  yourName: 'Your name',
  yourEmail: 'Your email address',
  password: 'Password',
  giveEmail: 'Write your email address.',
  emailNotWhole: 'This is not a whole address, such as ada@example.org.',
  giveName: 'Write the name people call you.',
  passwordHint: 'At least {{min}} characters. A few words in a row are easy to remember.',
  choosePassword: 'Choose a password.',
  passwordShort: 'Use at least {{min}} characters. A few words in a row do.',
  givePassword: 'Write your password.',

  // The sign-in page.
  openWica: 'Open Wica',
  createAnAccount: 'Create an account',
  newHere: 'Are you new here?',
  signIn: 'Sign in',
  signInAgain: 'sign in again',
  signInFailed: 'the sign-in failed',
  loadingWay: 'Loading the way to sign in',
  onePerson: 'this Wica is for one person',
  onePersonHow:
    'It has no sign-in: it opens signed in on the computer it runs on. On that computer, run <c>wica</c> and it opens this page for you.',
  usualAccount: 'You sign in with your usual account, on {{sso}}. You then come back here.',
  continueTo: 'Continue to {{sso}}',
  signInAnyway: 'Sign in anyway',
  backToConversation: 'Back to the conversation',
  noAccountFound:
    '{{sso}} let you in, and this Wica found no account for you. If you already used this Wica, your account is still there: ask an administrator for the link that ties it to {{sso}}. A new account would be empty.',
  iAmNew: 'I am new here',
  seeWrong: 'See what is wrong',
  backToWica: 'Go back to Wica',

  // Why a sign-in through an SSO failed.
  errorAccessDenied:
    'The sign-in was refused there. Try again, or ask whoever manages your accounts.',
  errorFlowExpired: 'The sign-in took too long, or began in another browser. Start it again.',
  errorProofRefused: 'Wica could not check what came back from there. Start again.',
  errorSsoUnreachable:
    'The server that signs people in does not answer. Try again in a moment, or tell your administrator.',
  errorStorageUnavailable: 'Wica could not do this right now. Try again in a moment.',
  errorPersonDeactivated:
    'This account has no access to this Wica any more. Ask an administrator of this Wica.',
  /** After why this Wica makes no new account. */
  accountStillThere:
    'If you already used this Wica, your account is still there: ask for the link that ties it to you.',
  errorNotInDirectory:
    'Your company did not tell this Wica who you are, so it cannot let you in. Ask an administrator of this Wica.',
  errorLinkEnded:
    'The link that ties your account was used already, or is too old. Ask an administrator for a new one.',
  errorOtherAccount:
    'You already have another account on this Wica, so the link could not give you this one. If you do not need the other one, sign in, delete it in Settings under Your data, then open the link again.',
  errorSessionEnded: 'You were signed out. Sign in again to continue.',
  errorUnfinished: 'The sign-in did not finish. Start it again.',

  // What of a guest comes with them.
  conversationStays:
    'The conversation stays yours: you find it in your account, with everything said in it.',
  conversationComes: 'The conversation comes with you: you find it in your account.',
  madeEitherWay:
    'A new account keeps everything you have here. In an account you already have, you find the conversations shared with you, but not the Wicamarades you made here.',
  madeNew: 'A new account keeps everything you have here, your Wicamarades included.',
  madeKnown:
    'The conversations shared with you come with you. The Wicamarades you made here do not: only a new account keeps them.',

  // A passkey, a link or a password.
  useYourPasskey: 'Use your passkey',
  otherWay: 'Or come in another way:',
  passkeyAsk: 'Did you save a passkey, on this device or on your phone? It brings you in at once.',
  useAPasskey: 'Use a passkey',
  passkeyUnknown: 'No account here has this passkey any more. Come in another way.',
  passkeyUnused: 'No passkey was used. Try again, or come in another way.',
  lookAtEmails: 'Look at your emails',
  linkOnItsWay: 'If {{email}} can come in here, a link is on its way to it.',
  openLinkHere:
    'Open it in this browser, so that the conversation comes with you: it brings you in, once.',
  openLinkAnywhere: 'Open it on the device you want to use: it brings you in, once.',
  linkTime: 'The email says how long it works.',
  nothingCame:
    'Nothing after a minute? Look among the junk mail, check the address, or use the link of the last email you had from this Wica. An administrator can help you too.',
  crowded:
    'Many people are asking for a link at this moment, so an email may not leave. If none comes, ask again in a quarter of an hour.',
  sendAgain: 'Send it again',
  changeAddress: 'Change the address',
  linkHint: 'Wica emails you a link that brings you in, also if you are new here.',
  emailLink: 'Email me a link',
  usePassword: 'Use a password',
  forgottenLink: 'Forgotten, or none yet? Have a link emailed instead.',
  forgottenAsk: 'Forgotten? An administrator of this Wica can give you a link that brings you in.',
  invitationOnly:
    'Some Wicas create accounts on invitation only. If yours does, use the address that was invited, or ask its administrator to invite you.',
  createTheAccount: 'Create the account',
  haveAccount: 'I have an account',

  // What a link opens.
  readingLink: 'Reading the link',
  comeIn: 'Come in',
  linkEnded: 'This link no longer works',
  linkEndedWhy: 'It was used already, it is too old, or a newer change replaced it.',
  askAdministratorLink: 'Ask an administrator of this Wica for a new one.',
  askSignInLink: 'Ask for a new one on the sign-in page.',
  goToSignIn: 'Go to sign-in',
  welcomeToWica: 'Welcome to Wica',
  welcomeBack: 'Welcome back, {{name}}',
  addressConfirmed: 'Your address {{email}} is confirmed. What should Wica call you?',
  linkBringsIn: 'This link brings you in to your account in this browser.',
  createMyAccount: 'Create my account',
  nowThrough:
    'This Wica now lets people in through {{sso}}. Sign in there with your own account: it opens your account here from then on, with everything you had.',
  confirmed: 'Your address is confirmed',
  confirmedNext:
    'From now on, Wica emails you a link at {{email}} whenever you need one to come in.',
  goOn: 'Go on',
  otherAccountOpen: 'Another account is open here',
  signInFirst: 'Sign in first',
  otherAccountHow:
    'This link confirms the address of another account than the one signed in here. Sign out, sign in with the account that asked for it, then open the link again.',
  signInFirstHow:
    'Sign in with the account that asked for this link, in this browser, then open the link again.',
  goHome: 'Go to Home',
  yourAddressAsk: 'Is this your address?',
  addressUse: 'Wica will use {{email}} for your account, to email you a link when you need one.',
  yesUseIt: 'Yes, use it',

  // What Wica asks as someone arrives.
  loading: 'Loading',
  giveCode: 'Paste the code from the server.',
  codeWrong:
    'This is not the code, or it was replaced: the server writes a new one each time it starts. Take the last one.',
  firstAdministrator: 'First administrator',
  welcome: 'Welcome, {{name}}',
  nobodyAdministers:
    'Nobody looks after this Wica yet. If you installed it, paste the code its server wrote when it started: you become its administrator, and choose its settings next.',
  code: 'Code from the server',
  becomeAdministrator: 'Become the administrator',
  notMe: 'Not me',
  whereCode: 'Where is the code?',
  codeIsThere:
    'In what the server wrote, on a line that says that this Wica has no administrator yet. With Docker, <c>docker compose logs wica</c> shows it. On Cloudflare, it is in the logs of the Worker.',
  passkeyNotSaved:
    'No passkey was saved. Try again, or do it later in the settings, under Sign-in.',
  nextTime: 'Next time',
  onePress: 'Come in with one press next time',
  passkeyAbout:
    'Save a passkey: this device then knows you by your finger, your face or the code that unlocks it. There is nothing to remember, and nobody can steal it from Wica.',
  savePasskey: 'Save a passkey',
  notNow: 'Not now',

  // The texts of the association.
  loadingTexts: 'Loading the texts to accept',
  textOf: 'Text {{place}} of {{total}}',
  accept: 'I accept',
  decline: 'Decline and sign out',

  // The application on this computer.
  haveApplication: 'Do you have Wica on this computer?',
  openInWica: 'Open this in Wica',

  // Back from the sign-in of a provider.
  closeTab: 'Close this tab',
  tabStays: 'Your browser keeps this tab open. Close it yourself.',
  readingEnd: 'Reading how the sign-in ended',
  noAnswer: 'Wica does not answer',
  goToWica: 'Go to Wica',
} as const
