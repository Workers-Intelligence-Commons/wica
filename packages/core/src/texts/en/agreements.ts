// What a person agrees to (ADR 0056): a change of permission that an agent proposes, and the two
// answers to a call that such a change goes with. The person decides on these words, so another
// language says each thing they say and holds each value.

export const agreements = {
  // What a person agrees to on this computer
  openFolderWrite:
    'Let your Wicamarades read, change and delete everything in the folder {{path}}.',
  openFolderRead:
    'Let your Wicamarades read everything in the folder {{path}}, without changing it.',
  closeFolder: 'Close the folder {{path}} to your Wicamarades.',
  openTerminal:
    'Let your Wicamarades run any command on this computer, as {{account}}. They can then do all that this account can: read, change or delete any of its files, those of Wica included.',
  closeTerminal: 'Stop your Wicamarades from running commands on this computer.',
  approveMachine:
    'Pair the computer that shows the code {{code}}, so that your Wicamarades can work on it.',

  // Contacts
  takeUsername: 'Take the username @{{username}}, by which others find you.',
  askContact: 'Ask {{who}} to be your contact.',
  acceptContact: 'Accept {{who}} as your contact.',
  refuseContact: 'Refuse {{who}} as your contact.',
  withdrawContact: 'Take back your request to {{who}}.',
  removeContact: 'Remove {{who}} from your contacts. What you share with each other stays.',
  blockPerson:
    'Block {{who}}. Each of you loses what the other shared, and they lose all they have of yours, whoever gave it. They are not told.',
  unblockPerson:
    'Unblock {{who}}. What was shared with them stays ended, except what everyone in an organization they are in, or on this Wica, has.',

  // Things that are shared, given and taken back
  agent: 'the Wicamarade',
  channel: 'the channel',
  machine: 'the machine',
  connector: 'the service',
  skill: 'the skill',
  model: 'the access to models',
  folder: 'the folder',
  bank: 'the bank',
  seeIt: 'see it',
  useIt: 'see it and use it',
  manageIt: 'see it, use it and settle everything about it, with who else has it',
  seeHer: 'see it',
  useHer: 'see it and use it',
  manageHer: 'see it, use it and settle everything about it, with who else has it',
  everyoneHere: 'everyone who has an account on this Wica',
  everyoneIn: 'everyone in {{name}}',
  anyoneWithLink: 'Anyone with the link',
  shareRoom: 'Share {{thing}} {{name}} with {{who}}. {{gives}}',
  shareBank:
    'Share the bank {{name}} with {{who}}, who can then spend what is in it, on your key. They never see the key.',
  shareThing: 'Share {{thing}} {{name}} with {{who}}, who can then {{does}}.',
  onceAccepted: 'It opens once {{who}} accepts to be your contact.',
  ownKeyPays: 'Your own key pays for what they ask there.',
  bankPays: 'Your bank {{name}} pays for what they ask there.',
  takeBack:
    'Take back what {{giver}} gave {{who}} of {{thing}} {{name}}, and what others got from it. What someone else gave {{who}} stays.',
  takeBackFromYou:
    'Take back what {{giver}} gave you of {{thing}} {{name}}, and what others got from it. What someone else gave you stays.',
  you: 'you',
  stopSharing: 'Stop sharing {{thing}} {{name}} with {{who}}, and with whoever got it from them.',
  stopSharingYou: 'Stop sharing {{thing}} {{name}} with you, and with whoever got it from you.',
  linkToBank:
    'Make a link to the bank {{name}}. Anyone with the link can spend what is in it, on your key, with Wicamarades of their own. They never see the key.',
  linkTo: 'Make a link to {{name}}. {{gives}}',
  closeLinkNobody: 'Close the link to {{name}}. Nobody came by it.',
  closeLink_one: 'Close the link to {{name}}. The person who came by it can no longer open it.',
  closeLink_other:
    'Close the link to {{name}}. The {{count}} people who came by it can no longer open it.',

  // Giving a copy of a Wicamarade
  copyLinkTo:
    'Make a link that gives a copy of {{agent}}, named {{name}}. Anyone with the link can make a Wicamarade of their own from it. They never talk with yours, and get none of its notes, conversations or access.',
  copyAbout: 'They read that it is for this: {{about}}.',
  copyText: 'This text leaves as its instructions: {{text}}.',
  copyNoText: 'No instructions leave with it.',
  copyNeeds: 'They read that it works better with {{needs}}.',
  cutCopyLink:
    'Cut the link that gives a copy of {{name}}. Copies already made stay with whoever made them.',
  takeCopy:
    'Make a Wicamarade of your own from {{name}}, which {{who}} gives. No service and no computer is connected to it, and it runs on your model, at your cost.',
  takeCopyFor:
    'Make a Wicamarade from {{name}}, which {{who}} gives. It works for {{organization}}, as the one that proposes it does, and what it spends counts there. No service and no computer is connected to it.',
  takeText: 'It follows these instructions, which {{who}} wrote: {{text}}.',
  takeNoText: 'It comes with no instructions.',
  takeSkills: 'It comes with these skills, which you can already use: {{skills}}.',
  takeNeeds: 'It works better with {{needs}}.',

  // Connecting a service
  serviceAt: '{{name}} at {{host}}',
  connectBoth: 'Connect {{service}} and give it to {{agent}}',
  connectAlone: 'Connect {{service}} only',

  // Accounts, organizations and administrators
  owner: 'owner',
  admin: 'admin',
  member: 'member',
  viewer: 'viewer',
  removeFrom: 'Remove {{who}} from {{where}}.',
  giveRole: 'Give {{who}} the role of {{role}} in {{where}}.',
  makeAdministrator:
    "Make {{who}} an administrator of this Wica, who manages everyone's accounts, limits and rules.",
  endAdministrator: 'Make {{who}} no longer an administrator of this Wica.',
  firstAdministrator: 'Make you the first administrator of this Wica.',
  leave: 'Leave {{where}}.',
  signUpOpen: 'Let anyone create an account on this Wica.',
  signUpInvited: 'Let only the people an administrator invited create an account on this Wica.',
  invite: 'Let {{email}} create an account on this Wica.',
  withdrawInvitation: 'Withdraw the invitation of {{email}} to create an account on this Wica.',
  acceptAccount: 'Accept the request of {{email}}, who can then create an account on this Wica.',
  linkToTie:
    'Make a link that gives the account of {{who}} to whoever opens it and comes in through the SSO, once, within a day.',
  linkToEnter: 'Make a link that lets whoever opens it in as {{who}}, once, within a day.',
  accessBack: 'Give {{who}} their access to this Wica back, with everything they had.',

  // The directory behind the SSO
  scimToken:
    'Give a new token to the directory behind the SSO: with it, it creates and removes people here, and the former token stops working.',
  groupGives: 'the group {{group}} makes its members {{role}} of {{organization}}',
  noGroups: 'Have no group of the directory give a role in an organization any more.',
  groups:
    'Let the directory alone decide who is in these organizations: {{given}}. No other group gives a role.',
  scimClaim:
    'Recognize the people of the directory by the claim {{claim}} of the SSO, which decides whose account someone signs in to.',
  removeScim:
    'Stop the directory from creating and removing people here. Those it made stay, and come in through the SSO.',

  // Permissions
  wholeWica: 'everyone on this Wica',
  allYours: 'all your Wicamarades',
  key: 'the key {{name}}',
  program: 'the program {{name}}',
  programAt: 'the program {{name}} at {{host}}',
  everything: 'everything',
  everythingOn: 'everything on {{where}}',
  actionOn: '{{action}} on {{where}}',
  unknownAction: '{{action}} (no tool of Wica has this name)',
  no: 'is always refused',
  ask: 'asks you first',
  yolo: 'goes ahead without asking you',
  readsFreely: 'reads freely and asks you before it changes anything',
  ownOnly: 'goes ahead only on what is the agent’s own, and asks you otherwise',
  answers: 'For {{whose}}: {{what}} {{does}}.',
  stricter_one: 'The one answer that is stricter goes.',
  stricter_other: 'The {{count}} answers that are stricter go.',
  erasesAsk: 'Only what erases for ever still asks.',
  answersAbove:
    'For {{whose}}, take the answer of the level above for {{what}}, which then {{does}}.',

  // Banks and prices
  makeBank:
    'Make a bank named {{name}}: up to {{amount}} may be spent through your {{provider}} key by those you share it with. They never see the key.',
  makeBankEach:
    'Make a bank named {{name}}: up to {{amount}} may be spent through your {{provider}} key by those you share it with, {{each}} at most for each person. They never see the key.',
  changeBank: 'Change the bank {{name}}.',
  nameBank: 'Name it {{name}}.',
  eachAll: 'Each person may spend everything in it.',
  eachMost: 'Each person may spend {{amount}} of it.',
  fillBank: 'Add {{amount}} to the bank {{name}}, which those who have it may spend on your key.',
  guestWhoAsks: 'the guest who asks',
  addNothing: 'Add nothing to the bank {{name}} for {{who}}.',
  addCredit: 'Add {{amount}} to the bank {{name}}.',
  spendMore: 'Let {{who}} spend {{amount}} more of it.',
  payOwn: 'Pay for {{room}} with your own key.',
  payBank: 'Have the bank {{bank}} pay for {{room}}.',
  yourKeys: 'your keys',
  wicaKeys: "this Wica's keys",
  keysOf: 'the keys of {{name}}',
  forgetPrice: 'Forget the price given for {{model}} on {{keys}}.',
  countPrice:
    'Count {{model}} on {{keys}} at ${{read}} a million tokens read and ${{output}} a million written, ${{cacheRead}} for those read again and ${{cacheWrite}} for those kept to be. Limits and banks go by it.',

  // What has access to the account
  disconnectAll:
    'Disconnect everything that has access to your account: your passkeys, your keys, your programs, and every browser but the one you accept this in.',
  notificationsStay: 'The notifications of {{name}} stay.',
  makeKey:
    'Create a key named {{name}} that lets a program do in Wica everything you can, under its own permissions.',
  makeKeyFor: 'Create a key named {{name}} that lets a program act for you, only for: {{rights}}.',
  revokeKey: 'Revoke the key {{name}}: the programs that use it stop at once, for good.',
  disconnectProgram: 'Disconnect {{name}}: it stops acting for you at once.',

  // What a Wicamarade may use, and what reaches the person
  connectors: 'connectors: {{names}}',
  machines: 'machines: {{names}}',
  skills: 'skills: {{names}}',
  models: 'models: {{names}}',
  everyOne: 'every one you may use',
  everySkill:
    'every one you may use, and of those that other people share with you only what you gave it',
  none: 'none',
  grants: 'Change what {{agent}} may use, and nothing else. {{each}}.',
  writtenBy:
    '{{who}} wrote {{skill}} and may change it. This is its description: {{description}}. Its whole text is not shown here: to read it before you accept, open Settings, then Wicamarades, then {{agent}}, and press {{skill}}.',
  giveToAgent: 'Let {{agent}} use {{thing}} {{name}}.',
  takeFromAgent: 'Stop {{agent}} from using {{thing}} {{name}}.',
  newAddress:
    'Give {{agent}} a new address: whoever has it wakes this Wicamarade, and the old address stops working.',
  emailPlace: 'the address {{address}}',
  topicPlace: 'the topic {{topic}} on {{server}}',
  forAll: 'for everything',
  forNormal: 'for what is of normal urgency or more',
  forHigh: 'only for what is urgent',
  passLow: 'everything still comes',
  passNormal: 'only what is of normal urgency or more comes',
  passHigh: 'only what is urgent comes',
  passNothing: 'nothing comes',
  notQuiet: 'You have no quiet hours.',
  quiet: 'Your quiet hours are from {{from}} to {{to}} in {{timeZone}}, when {{passes}}.',
  notify: 'Send your notifications to {{places}}. {{quiet}}',
  notifyNowhere: 'Send your notifications to . {{quiet}}',
  separator: '; ',
} as const
