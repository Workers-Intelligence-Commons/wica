// The settings of a person and of an organization.

export const settings = {
  appearance:
    'Every device you sign in on follows what you choose here. Your Wicamarades can change it too, when you ask them.',
  textSize: 'Size of the text',
  usual: 'Usual',
  large: 'Large',
  larger: 'Larger',
  largest: 'Largest',
  theme: 'Theme',
  asTheSystem: 'As the system',
  light: 'Light',
  dark: 'Dark',
  language: 'Language',
  languageHint:
    'Your Wicamarades answer in the language you write to them in, whatever you choose.',

  // What several sections say.
  save: 'Save',
  saved: 'Saved.',
  remove: 'Remove',
  add: 'Add',
  name: 'Name',
  rename: 'Rename',
  renameNamed: 'Rename “{{name}}”',
  disconnect: 'Disconnect',
  copied: 'Copied',
  emailAddress: 'Email address',
  whoCanUse: 'Who can use it',
  onlyYou: 'Only you',
  membersOf: 'Members of {{name}}',
  wrongName: 'Write a name with letters or digits.',
  removePlace: 'Remove: {{name}}',
  signInAgain: 'Sign in again',
  createdOn: 'Created on {{date}}',
  advanced: 'Advanced',

  // The names of the sections, and of the roles.
  profileTitle: 'Profile',
  appearanceTitle: 'Appearance',
  signInTitle: 'Sign-in',
  wicamaradesTitle: 'Wicamarades',
  modelsTitle: 'Models',
  connectorsTitle: 'Connectors',
  skillsTitle: 'Skills',
  machinesTitle: 'Machines',
  notificationsTitle: 'Notifications',
  permissionsTitle: 'Permissions',
  programsTitle: 'Connected programs',
  dataTitle: 'Your data',
  membersTitle: 'Members',
  usageLimitsTitle: 'Usage limits',
  accountsTitle: 'Accounts',
  howPeopleSignIn: 'How people sign in',
  organizationsTitle: 'Organizations',
  everyonesModels: 'Everyone’s models',
  everyonesConnectors: 'Everyone’s Connectors',
  everyonesSkills: 'Everyone’s skills',
  everyonesPermissions: 'Everyone’s permissions',
  emailTitle: 'Email',
  searchTitle: 'Search by meaning',
  filesTitle: 'Files',
  subscriptionsTitle: 'Subscriptions',
  registeredServices: 'Registered services',
  limitsTitle: 'Limits',
  roleOwner: 'Owner',
  roleAdmin: 'Admin',
  roleMember: 'Member',
  roleViewer: 'Viewer',
  you: 'You',
  thisInstance: 'This Wica Instance',

  // The room of the settings.
  title: 'Settings',
  version: 'Wica {{version}}',
  loading: 'Loading your settings',
  backToAll: 'Back to all settings',
  organizationLoading: 'Loading the organization',
  noSection: 'No such section',
  notYours: 'This section is not one of yours. <a>Go to {{section}}</a>.',
  wicaLoading: 'Loading the settings of this Wica',
  servicesToRegister: 'Services to register with',
  otherLimits: 'Other limits',
  aloneLimits: 'How much your Wicamarades do by themselves, and how large a file may be.',
  registered:
    'These services let people sign in only once this Wica is registered with them. You do it once, on their site, then everyone here can connect them.',
  registeredAlone:
    'These services let you sign in only once this Wica is registered with them. You do it once, on their site, then you can connect them.',

  // What a section says when something fails.
  sessionEnded: 'Your session ended. Sign in again to continue.',
  notNow: 'Wica could not do this right now. Try again in a moment.',
  noLonger: 'You can no longer change this. Ask an admin of {{organization}} if you need it.',

  // The proof asked before a change of what lets someone in.
  notYourPassword: 'This is not your password.',
  noPasskeyUsed: 'No passkey was used. Try again.',
  isItYou: 'Is it you?',
  isItYouWhy:
    'You came in a while ago. Before this changes what lets you in, Wica checks that it is you.',
  usePasskey: 'Use your passkey',
  yourPassword: 'Your password',
  goOn: 'Go on',
  signInWithin: 'Sign in again, then make this change within 15 minutes.',

  // The limits of what is spent on models.
  limitWrong: 'Use an amount of 0 or more, or a share between 0 and 100 %.',
  limitsOfOrganization:
    'The most {{name}} and each of its members may spend each month on the keys of {{name}}. What someone pays with their own key does not count here. A Wicamarade stops when a limit is reached, and it starts again on the first of the next month.',
  limitsOfWica:
    'The most everyone together, and each account, may spend each month on the keys of this Wica. What someone pays with their own key does not count here. Limits start again on the first of each month.',
  limitsLoading: 'Loading the usage limits of {{name}}',
  limitsLoadingHere: 'Loading the usage limits of this Wica',
  limitFor: 'Limit for {{name}}',
  limitForHere: 'Limit for this Wica',
  limitsMembers: 'Members',
  limitsAccounts: 'Accounts',
  limitAmount: 'An amount',
  limitShare: 'A share',
  limitNone: 'No limit',
  dollarsPerMonth: 'US dollars per month',
  percentOf: "Percent of {{name}}'s limit",
  percentOfWica: "Percent of this Wica's limit",
  percentOfLimit: 'Percent of the limit',
  spent: '{{spent}} spent this month',
  spentOf: '{{spent}} spent this month, of {{limit}}',

  // The section of the Wicamarades.
  matesExplained:
    'Each Wicamarade uses everything you may use, except a skill someone else wrote, until you choose for it here, and asks you as you choose. You give it a tool in its own room.',
  matesCrab:
    'The crab that sets Wica up makes Wicamarades with you. Open your conversation with it to read it again, or to ask for more.',
  talkToCrab: 'Talk to the crab',
  matesLoading: 'Loading your Wicamarades',
  noMate: 'No Wicamarade yet. You make one from Home.',

  // The profile.
  nameNotSaved: 'Your name was not saved. Use 1 to 100 characters.',
  administers: 'You administer this Wica.',
  nameAlone: 'Your name in Wica.',
  nameSeen: 'How other people on this Wica see you.',
  yourOrganizations: 'Your organizations',
  signOut: 'Sign out',
  usernameSaved: 'Saved. You are @{{username}}.',
  username: 'Username',
  usernameHint: 'How others find you to share something. Your email is never shown to them.',
  usernameSave: 'Save the username',

  // What lets the person in.
  waysLoading: 'Loading how you sign in',
  waysSso:
    'You sign in through {{name}}. Your password and your devices are changed there, not here.',
  waysExplained:
    'What lets you in to this Wica. Keep two of them, so that you can still come in if you lose one.',
  lettingInLoading: 'Loading what lets you in',
  unknownAccess: 'Something you do not know',
  unknownAccessWhy:
    'If someone else may have been in your account, see what has access to it and end it.',
  seeAccess: 'See what has access',
  passkeySaved: 'Your passkey is saved.',
  passkeys: 'Passkeys',
  passkeysExplained:
    'A passkey lets a device in with your finger, your face or the code that unlocks it, in one press and with nothing to remember.',
  passkeyOn: 'Saved on {{date}}',
  passkeyUsed: 'Saved on {{date}}, last used on {{used}}',
  savePasskey: 'Save a passkey',
  saveAnotherPasskey: 'Save another passkey',
  passkeysNotHere: 'This browser takes no passkeys. Open Wica in another one to save one.',
  passkeysNoAddress:
    'Browsers take passkeys only from a Wica with a name and a secure address, one that starts with https.',
  passkeyLeft: 'No passkey was saved. Try again when you are ready.',
  removePasskey: 'Remove a passkey',
  removePasskeyAsk: 'Remove {{name}}? It no longer lets you in. Remove it from your device too.',
  addressNone:
    'Confirm an address, and Wica can email you a link that brings you in whenever you lose the rest.',
  addressKnown: 'Wica can email a link there that brings you in, on any device.',
  change: 'Change',
  yourAddress: 'Your email address',
  newAddress: 'New email address',
  addressSent:
    'Wica sent a link to {{address}}. Open it in this browser to confirm the address. It works once, for 30 minutes.',
  confirmAddress: 'Confirm this address',
  sendAgain: 'Send it again',
  passwordSet: 'Your password is set. Your other browsers are signed out.',
  password: 'Password',
  passwordNone:
    'You have no password, and you need none as long as something else here lets you in.',
  passwordWith: 'You type it with {{address}}.',
  passwordAddress: 'Email address you will type with it',
  newPassword: 'New password',
  savePassword: 'Save the password',
  choosePassword: 'Choose a password',
  changePassword: 'Change the password',
  removePassword: 'Remove your password',
  removePasswordAsk: 'Remove your password? It no longer lets you in.',

  // What else has access to the account.
  anotherBrowser: 'Another browser',
  signedInOn: 'Signed in on {{date}}',
  accessPasskey: 'Passkey saved on {{date}}',
  accessPasskeyStays: 'Passkey saved on {{date}}, which stays',
  accessKey: 'Program with one of your API keys',
  accessProgram: 'Program you signed in',
  accessNotified: 'Receives your notifications',
  othersEnded: 'Everything else is disconnected.',
  stillAccess: 'What still has access',
  hasAccess: 'What has access to your account',
  accessLoading: 'Loading what has access to your account',
  accessNone: 'Nothing else has access to your account: only this browser.',
  accessAfterChange:
    'A change of password stops none of these: they still reach your account. If you know them all, keep them.',
  accessBesides: 'Besides this browser, these reach your account.',
  passkeysStay:
    'Your passkeys stay, because nothing else lets you in. Remove the ones you do not know in the list of your passkeys.',
  disconnectOthers: 'Disconnect everything else',
  keepThem: 'Keep them',

  // The programs that act for the person.
  programsExplained:
    'These programs act for you in Wica, such as an editor you signed in or a script with one of your keys. Disconnect one you no longer use.',
  programsLoading: 'Loading your connected programs',
  keysLoading: 'Loading your API keys',
  noProgram: 'No program is connected.',
  signedInAsYou: 'Signed in as you',
  usesKey: 'Uses an API key created on {{date}}',
  revoke: 'Revoke',
  disconnectProgram: 'Disconnect a program',
  disconnectProgramAsk:
    'Disconnect “{{name}}”? It stops acting for you at once, until you sign it in again.',
  revokeKey: 'Revoke a key',
  revokeKeyAsk: 'Revoke the key “{{name}}”? Programs that use it stop at once, for good.',
  worksUntil: 'Works until {{date}}',
  worksNoLonger: 'No longer works since {{date}}',
  withoutYou: 'What {{name}} may do without you',

  // The keys of the person.
  reachAll: 'Everything you can do',
  reachMates: 'Your Wicamarades only',
  createKey: 'Create a key',
  createKeyWhy:
    'A key lets a script or another application use Wica as you. Anyone with the key can, so keep it secret.',
  keyNameHint: 'Tells this key apart, such as the script that uses it.',
  keyReach: 'What it can do',
  newKey: 'Your new key',
  copyKeyNow: 'Copy this key now. Wica will not show it again.',
  copy: 'Copy',
  copiedIt: 'I copied it',

  // The permissions.
  unasked: 'May it send messages to your Wicamarades and set timers without asking you each time?',
  unaskedHint: 'You can change this later in Settings, under Connected programs.',
  unaskedAsk: 'Ask me each time',
  unaskedAllow: 'Without asking',
  yours:
    'Choose what your Wicamarades do without you. No refuses, Ask waits for your yes each time, and YOLO goes ahead. A Wicamarade can have its own answers, in its settings.',
  ofWica:
    'Choose what every Wicamarade on this Wica does without asking. Organizations and people can be stricter than what you set here, never wider.',
  ofOrganization:
    'Choose what Wicamarades that work for this organization do without asking. Its members can be stricter than what you set here, never wider.',
  ofMate:
    'Choose what {{name}} does without you. What you leave as above follows what you chose for all your Wicamarades.',
  ofProgram:
    'Choose what {{name}} does without asking you. YOLO for your Wicamarades does not count for a program.',
  yoloTitle: 'Turn YOLO on?',
  yoloWhat:
    'With YOLO, nobody asks you first. What you chose is done at once, in your name: a message is sent, a file is changed, something is bought. You see it afterwards in the conversation.',
  yoloStill:
    'Only what erases for ever still asks you: an account, a conversation, a thing on a shelf or a skill. You can take YOLO back whenever you want. Wica says this once.',
  yoloOn: 'Turn YOLO on',
  permissionsLoading: 'Loading the permissions',
  everything: 'Everything',
  services: 'Services',
  permissionMachines: 'Machines',
  inWica: 'What they do in Wica, one by one',
  gone: 'One that is gone',
  oneByOne: '{{name}}, one by one',
  proposes:
    'A Wicamarade never changes a permission by itself: it proposes the change, and you accept or refuse.',
  findAction: 'Find an action',
  findActionHint: 'For example: message, skill, key.',
  noAction: 'Nothing has these words.',
  alwaysAsks: 'It erases for ever, so it always asks you.',
  showAll: 'Show all {{all}}',

  // The answers of a permission, and where each comes from.
  no: 'No',
  ask: 'Ask',
  yolo: 'YOLO',
  fromWica: 'from this Wica',
  fromNamed: 'from {{name}}',
  fromOrganization: 'from the organization',
  fromOwner: 'from its owner',
  fromMates: 'from all your Wicamarades',
  fromEverything: 'from “Everything”',
  fromItsLine: 'from its own line',
  fromMachine: 'from the machine',
  fromService: 'from the service',
  byDefault: 'by default',
  readFreely: 'read freely, Ask before a change',
  ownFreely: 'YOLO on its own things, Ask on yours',
  held: '{{answer}}, {{from}}',
  defaultIs: 'By default: {{held}}',
  aboveIs: 'As above: {{held}}',
  staysOn: 'It stays on {{held}}, which nobody can widen here.',
  stricter_one: 'One answer below is stricter than YOLO, and still holds.',
  stricter_other: '{{count}} answers below are stricter than YOLO, and still hold.',
  removeStricter_one: 'Remove that answer',
  removeStricter_other: 'Remove these {{count}} answers',

  // The accounts of this Wica.
  accountsExplained: 'Every account on this Wica, and who may create one.',
  accounts: 'Accounts',
  accountsLoading: 'Loading the accounts of this Wica',
  notThrough: 'Not signed in through {{sso}} yet',
  adminUntil: 'Administrator until {{date}}',
  notAdminUntil: 'Not an administrator until {{date}}',
  administrator: 'Administrator',
  noAccessSince: 'No longer has access, since {{date}}',
  removeAdmin: 'Remove administrator',
  makeAdmin: 'Make administrator',
  giveBack: 'Give access back',
  linkToSso: 'Link to the SSO',
  letThemIn: 'Let them in',
  removeAdminTitle: 'Remove an administrator',
  makeAdminTitle: 'Make an administrator',
  makeAdminAsk:
    'Make {{name}} an administrator? They can then manage every account, organization and setting of this Wica.',
  stopAdminAsk: 'Stop being an administrator of this Wica? You lose access to these settings.',
  removeAdminAsk:
    'Remove {{name}} as an administrator? They lose access to the settings of this Wica.',
  giveBackAsk:
    'Give {{name}} access to this Wica again? They find everything they had. If they have no way to sign in, make them a link with “Let them in”.',
  asking: 'Asking for an account',
  askedOn: 'Asked on {{date}}',
  accept: 'Accept',
  refuse: 'Refuse',
  turnedAway:
    'Wica sends new people a limited number of emails an hour, and on {{date}} more were asked for. If you do not expect so many people, turn off the creation of accounts by anyone below, and invite those you want: their emails always leave. Otherwise it settles by itself.',
  late: '{{name}} has not signed in through {{sso}} yet.',
  latePeople: '{{people}} people have not signed in through {{sso}} yet.',
  lateUntil: '{{name}} has not signed in through {{sso}} yet, and has until {{date}}.',
  latePeopleUntil:
    '{{people}} people have not signed in through {{sso}} yet, and have until {{date}}.',
  nobodyLoses:
    'Nobody loses their access before an administrator came in that way: do it first, to see that it works.',
  afterThatDay:
    'After that day, their browsers, keys, programs and timers stop until they do. Nothing is erased.',
  lost_one:
    '{{sso}} cannot find the account of {{names}} by an address confirmed on both sides. Give them a link: opened once, it ties their account to {{sso}}.',
  lost_other:
    '{{sso}} cannot find the account of {{names}} by an address confirmed on both sides. Give each of them a link: opened once, it ties their account to {{sso}}.',
  beforeMove: 'Before this Wica moves to the accounts of a company: {{people}} to prepare',
  noAddressYou: 'You have no confirmed address.',
  noAddressYouAnd: '{{names}} have no confirmed address.',
  noAddress_one: '{{names}} has no confirmed address.',
  noAddress_other: '{{names}} have no confirmed address.',
  noAddressWhy:
    'An SSO finds the account of someone by that address, so confirm it first, in Settings under Profile, once this Wica sends emails. After the move, a link you make here also ties an account to the SSO.',
  letInAgain: 'Let {{name}} in again',
  tieTo: 'Tie an account to {{sso}}',
  letInWhy:
    'For someone who lost their password or their device: a link that brings them in, once, within a day. Whoever opens it comes in as {{name}}, so give it to them alone.',
  tieOwnWhy:
    'For you, when {{sso}} does not find your account: a link that leads to {{sso}}, once, within a day. Whoever opens it and signs in there has the account of {{name}} from then on, so keep it to yourself.',
  tieWhy:
    'For {{name}}, when {{sso}} does not find their account: a link that leads to {{sso}}, once, within a day. Whoever opens it and signs in there has the account of {{name}} from then on, so give it to them alone.',
  makeLink: 'Make the link',
  copyLinkOwn: 'Copy this link now and open it in this browser. Wica will not show it again.',
  copyLinkFor: 'Copy this link now and give it to {{name}}. Wica will not show it again.',
  copyLink: 'Copy the link',

  // Who may create an account.
  signUpLoading: 'Loading who may create an account',
  whoMayJoin: 'Who may create an account',
  ssoJoins: 'Everyone your SSO signs in can have an account',
  anyoneJoins: 'Anyone who reaches this Wica can create an account',
  ssoJoinsHint: 'Fit for the SSO of your company. Turn it off if anyone can make an account there.',
  anyoneJoinsHint: 'Anyone who finds the address of this Wica can join and use its models.',
  invitedJoin:
    'Only the addresses you invite below, and the guests you accept, can create an account, once each.',
  inviteAddress: 'Invite an email address',
  invite: 'Invite',
  invitedOn: 'Invited on {{date}}',
  withdraw: 'Withdraw',
  nobodyInvited: 'Nobody is invited and waiting to create an account.',

  // The members of an organization.
  viewerMay: 'You can read what {{organization}} shares with its members.',
  memberMay:
    "You can talk to {{organization}}'s Wicamarades and use its models, machines, Connectors and skills.",
  adminMay: 'You can also manage them, the members and the usage limits.',
  ownerMay: 'You can also make and remove owners.',
  lastOwner: '{{name}} needs at least one owner. Make someone else owner first.',
  ownersOnly: 'Only an owner can make or remove an owner.',
  managedAsAdmin: 'You manage {{name}} as an administrator of this Wica.',
  yourRole: 'Your role: {{role}}.',
  membersLoading: 'Loading the members of {{name}}',
  memberYou: '{{name}} (you)',
  roleUntil: '{{role}} until {{date}}',
  roleOf: 'Role of {{name}}',
  notMemberUntil: 'Not a member until {{date}}',
  leaveOrganization: 'Leave this organization',
  removeMember: 'Remove a member',
  removeMemberAsk:
    'Remove {{name}} from {{organization}}? They lose access to what {{organization}} shares.',
  changeOwnRole: 'Change your own role',
  changeMyRole: 'Change my role',
  becomeAsk: 'Become {{role}} of {{name}}? You may not be able to change it back yourself.',
  leave: 'Leave',
  leaveAsk: 'Leave {{name}}? You lose access to what it shares, until an admin adds you again.',
  addressUnconfirmed:
    'No account on this Wica has confirmed this address. Pick the person in the list below.',
  addMember: 'Add a member',
  memberNoEmail:
    'This Wica sends no email, so new accounts confirm no address: pick the person in the list below.',
  memberAddress:
    'An address the person confirmed on their account. They need an account on this Wica first.',
  role: 'Role',
  candidatesLoading: 'Loading the accounts',
  allMembers: 'Everyone on this Wica is a member already.',
  addNamed: 'Add {{name}}',

  // The organizations of this Wica.
  idWrong: 'Write an identifier with letters or digits.',
  idReserved: 'Wica’s addresses already use this word. Choose another identifier.',
  idTaken: 'An organization already uses this identifier.',
  idLetters: 'Use lowercase letters, digits and dashes.',
  organizationsLoading: 'Loading the organizations of this Wica',
  noOrganization: 'No organization yet.',
  organizationCreated: 'Created on {{date}}',
  newOrganization: 'New organization',
  identifier: 'Identifier',
  identifierHint:
    'Lowercase letters, digits and dashes, used in addresses. It cannot change later. Left empty, it comes from the name.',
  create: 'Create',
  becomeOwner: 'You become its owner.',

  // The data of the person.
  download: 'Download',
  downloadWhat: 'Everything in your account, in one ZIP file. No key or password is in it.',
  whatIsIn: 'What is in it',
  whatIsInIt:
    'Your account, your conversations with their messages and their files, your skills, Connectors, permissions and settings.',
  downloadMine: 'Download my data',
  yourFiles: 'Room for your files',
  yourFilesLoading: 'Loading the room your files take',
  filesTake: 'Your files take {{used}} MB of the {{most}} MB this Wica keeps for each person.',
  filesRoom:
    'To make room, erase for good conversations or files on your shelves that you no longer need. What is in the trash still counts.',
  accepted: 'Texts you accepted',
  acceptedLoading: 'Loading the texts you accepted',
  textVersion: 'Version {{version}}',
  acceptedOn: 'Accepted on {{date}}',
  notDeleted: 'Your account was not deleted, and nothing was erased. Try again.',
  deleteAccount: 'Delete your account',
  deleteWhat: 'This erases everything in your account, and cannot be undone.',
  whatIsErased: 'What is erased',
  whatIsErasedIt: 'Your conversations, Wicamarades, skills, Connectors and keys.',
  openAgain: 'First open Wica again the way you started it, then come back here within 5 minutes.',
  whyAndHow: 'Why, and how',
  whyOpenAgain:
    'It keeps anyone else at this computer from deleting your account. Close this window, then open Wica from its icon near the clock, or as you open any application.',
  signInFirst: 'Sign in again first, then delete your account within 5 minutes.',
  deleteMine: 'Delete my account',
  deleteAsk_one: 'Delete your account and erase {{count}} conversations? This cannot be undone.',
  deleteAsk_other: 'Delete your account and erase {{count}} conversations? This cannot be undone.',

  // The skills.
  skillsYours:
    'A skill teaches your Wicamarades how to do one kind of task. They read it when a task matches its description.',
  skillsOrganization: "Skills every member's Wicamarades can use.",
  skillsWica: 'Skills every Wicamarade on this Wica can use.',
  skillsLoading: 'Loading your skills',
  skillsLoadingOf: 'Loading the skills of {{name}}',
  skillsLoadingHere: 'Loading the skills of this Wica',
  noSkill:
    'No skill yet. Write one, or ask a Wicamarade to write one for you: it asks you before saving it.',
  noSkillShared: '{{organization}} shares no skill yet.',
  yoursAlone: 'Yours',
  skillFrom: 'From {{who}}',
  skillWaits:
    'It waits: none of your Wicamarades uses it until you have read it and given it to one.',
  skillGivenTo: 'You gave it to: {{names}}.',
  skillNewText:
    'It has a new text, which waits until you have read and accepted it. Still on the one you accepted: {{names}}.',
  chooseWho: 'Choose who uses it',
  readNewText: 'Read the new text',
  edit: 'Edit',
  newSkill: 'New skill',
  removeSkill: 'Remove a skill',
  removeSkillAsk: 'Remove the skill “{{name}}”? Your Wicamarades can no longer use it.',
  whenWrong: 'Say when to use it, in 1024 characters at most.',
  skillTaken: 'You already have a skill named “{{name}}”.',
  editSkill: 'Edit {{name}}',
  skillNameHint:
    'Lowercase letters, digits and dashes, such as weekly-report. A space becomes a dash.',
  when: 'When to use it',
  whenHint: 'Your Wicamarades read this to decide when to use the skill. 1024 characters at most.',
  instructions: 'Instructions',
  inMarkdown: 'In Markdown.',
  saveSkill: 'Save the skill',

  // The notifications.
  passesAll: 'Everything',
  passesNormal: 'Normal and urgent',
  passesUrgent: 'Urgent only',
  emailTo: 'Email to {{address}}',
  ntfyTo: 'ntfy topic {{topic}} on {{server}}',
  placeConfirmed: '{{address}} is confirmed.',
  placeExpired: 'This link expired or was already used. Add the address again.',
  notificationsExplained: 'Where Wica tells you that a Wicamarade needs you or has news.',
  notificationsLoading: 'Loading your notifications',
  sendsNone: 'This Wica sends no notification.',
  otherPlaces: 'Other places',
  noneYet: 'Wica sends you no notification yet.',
  placeWaits: 'Waiting for you to open the link sent to {{address}}.',
  removeAPlace: 'Remove a place',
  removePlaceAsk: 'Remove {{name}}? Wica stops sending notifications there.',
  testSent: 'Sent to: {{places}}. It shows in a moment.',
  testMissed: 'Not received by: {{places}}. Turn it on again there, or try again later.',
  sendTest: 'Send me a test',
  addPlace: 'Add a place',
  where: 'Where',
  channelEmail: 'Email',
  server: 'Server',
  topic: 'Topic',
  which: 'Which notifications',
  hourWrong: 'Write each hour as 22:00.',
  quietHours: 'Quiet hours',
  holdBack: 'Hold back notifications at night',
  from: 'From',
  to: 'To',
  letThrough: 'Still let through',
  passesNothing: 'Nothing',

  // The devices that receive notifications.
  insecure:
    'Browsers show notifications only from a secure address, and this one starts with http. Open Wica at an address that starts with https, or use email or ntfy below.',
  applePhone:
    'On an iPhone or an iPad, only Wica on the Home Screen shows notifications. In Safari, press Share, then “Add to Home Screen”, and open Wica from there. Or use email or ntfy below.',
  unsupported:
    'This browser cannot show notifications, or a private window keeps it from doing so. Open Wica in Firefox, Chrome, Edge or Safari on a computer, or use email or ntfy below.',
  unconnected:
    'This computer is not connected to this Wica yet. Connect it in the settings of the application, then come back here.',
  blocked:
    'This browser blocks the notifications of Wica. Press the icon beside the address at the top of the browser, allow notifications for this site, then come back here.',
  unanswered:
    'Your browser was not told yes or no. Press the button again, then choose Allow. If it asks nothing, press the icon beside the address at the top of the browser and allow notifications.',
  unreached:
    'This browser could not reach the service that carries its notifications. Check your connection and try again. In Brave, first turn on “Use Google services for push messaging” in its privacy settings.',
  yourDevices: 'Your devices',
  notifyWhy:
    'Wica can tell you here when a Wicamarade needs you or has something to tell you, even when its page is closed. It shows who, never what was said.',
  browserAsks: 'Your browser asks you to allow it.',
  notifyHere: 'Notify me here',
  thisDevice: 'This device',
  addedOn: 'Added on {{date}}',

  // What the Wicamarades know, a passage of their notes at a time.
  knownTitle: 'What Wicamarades know',
  knownExplained:
    'Your Wicamarades write down what they need to remember, about you and your work. Here is all of it. You can correct a passage, or make them forget it at once.',
  knownPast:
    '“Forget” takes a passage out of the notes, not out of your past conversations: a Wicamarade can still find it again there. A conversation already open may also still have it.',
  knownLoading: 'Loading what your Wicamarades know',
  knownNoteLoading: 'Loading a note',
  knownNothing: 'Your Wicamarades have not noted anything yet.',
  knownBy_one: '{{who}}, {{count}} note',
  knownBy_other: '{{who}}, {{count}} notes',
  knownByAll: 'All your Wicamarades',
  knownByAllWhat: 'Each of your Wicamarades can read these notes.',
  knownWithout: 'No notes yet: {{names}}.',
  knownInstructions: 'Who it is and how it behaves',
  knownEmpty: 'This note is empty.',
  knownRest: 'Show the rest',
  knownRestOf: 'Show the rest: {{name}}',
  knownChanged:
    'This note changed since you opened it, so nothing was erased or corrected. Here it is as it is now.',
  knownUnsaved: 'Your correction was not saved, because its passage changed. You had written:',
  knownLost:
    'The note changed since, so this forgotten passage can no longer go back where it was. It said:',
  forget: 'Forget',
  forgetThis: 'Forget: {{words}}',
  forgetWith_one: 'Forget, with the passage under it: {{words}}',
  forgetWith_other: 'Forget, with the {{count}} passages under it: {{words}}',
  forgetUnder_one: '“Forget” takes the one under it too',
  forgetUnder_other: '“Forget” takes the {{count}} under it too',
  forgotten: 'Forgotten',
  undoForget: 'Undo',
  undoForgetThis: 'Undo, put back: {{words}}',
  correct: 'Correct',
  correctThis: 'Correct: {{words}}',
  correctWords: 'This passage',
} as const
