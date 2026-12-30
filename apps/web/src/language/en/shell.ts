// The frame around every page: the rail, the list of rooms, the search and the lines at the top.

export const shell = {
  welcome: 'Welcome @{{username}}. {{name}} is in your list.',
  changeUsername: 'Change my username',
  guest: 'Guest',
  toField: 'Go to the message field',
  toConversation: 'Go to the conversation',
  toWall: 'Go to the top of the room',
  toWaiting: 'Go to what waits for you',

  justMe: 'Just me',
  me: 'Me',
  everywhere: 'Everywhere',
  home: 'Home',
  homeWaiting_one: 'Home: one thing waits for you',
  homeWaiting_other: 'Home: {{count}} things wait for you',
  organizations: 'Organizations',
  changeOrganization: '{{name}}: change the organization',
  organizationsByName: 'Organizations by name',
  stopAsking: 'Stop asking what things are',
  ask: 'What is this? Click any part',
  menuAlone: '{{name}}: profile and trash',
  menu: '{{name}}: profile, trash and sign out',
  profile: 'Profile',
  signOut: 'Sign out',

  asksIn: 'Asks you in {{name}}',
  new: 'New…',
  newWicamarade: 'New Wicamarade',
  newChannel: 'New channel',
  newFolder: 'New folder',
  quickQuestion: 'Quick question',
  quickQuestions: 'Quick questions',
  roomsOf: 'Rooms of {{name}}',
  yourWicamarades: 'Your Wicamarades',
  wicamaradesOf: 'Wicamarades of {{name}}',
  wicamarades: 'Wicamarades',
  loadingWicamarades: 'Loading your Wicamarades',
  favorites: 'Favorites',
  changeFolder: 'Change the folder {{name}}',
  hideFolder: 'Hide the folder {{name}}',
  others: 'Others',
  hidden: 'Hidden',
  hiddenCount_one: '{{count}} hidden',
  hiddenCount_other: '{{count}} hidden',
  hiddenWaiting_one: '{{hidden}}, {{count}} waits for you',
  hiddenWaiting_other: '{{hidden}}, {{count}} wait for you',

  folderNew: 'What you tick stands together in your list, and keeps working as before.',
  folderKept:
    'What you tick stands together in your list. Removing the folder keeps what is in it.',
  nowIn: '{{name}} (now in {{folder}})',
  makeFolder: 'Make the folder',
  removeFolder: 'Remove the folder',

  find: 'Find a message or a room',
  findLabel: 'Words, a name or a title',
  findHint:
    'Words from a message, whatever their accents, or the name of a room. Enter opens the first one found.',
  roomsFound: 'Rooms found',
  messages: 'Messages',
  messagesFound: 'Messages found',
  moreMessages: 'Show more messages',
  looking: 'Looking in your conversations…',
  nothingFound: 'No message and no room has these words.',
  notLooked: 'Wica could not look in your messages.',
  partlyLooked: 'Wica could not look in all your messages.',
  anotherWicamarade: 'Another Wicamarade',

  outOfReach:
    'Wica is out of reach. What you read and write here is kept, and this page catches up by itself.',
  outOfReachOut: 'Wica is out of reach. This page catches up by itself.',
  nothingLive:
    'Nothing new can show here: Wica refuses the live connection of this page. Open Wica at its usual address. If this goes on, tell whoever runs it that it refuses WebSockets from here.',
  tryNow: 'Try now',
  turnedAway:
    'Very many people asked to come in on {{date}}, and some who are new here got no email. Those who have an account still get theirs.',
  whatToDo: 'See what to do',

  movedTry:
    'People now come in to this Wica through {{name}}. Try it first: nobody loses their access before an administrator came in that way. It finds your account if it knows you by {{email}}.',
  movedBefore:
    'Sign in once through {{name}} before {{day}}. It finds your account if it knows you by {{email}}; if not, ask an administrator for a link. Without that, this Wica stops for you that day, until you do. You lose nothing.',
  movedBeforeAdmin:
    'Sign in once through {{name}} before {{day}}. It finds your account if it knows you by {{email}}; if not, make a link for yourself under Accounts. Without that, this Wica stops for you that day, until you do. You lose nothing.',
  movedLink:
    '{{name}} cannot find your account by an address. Make a link for yourself under Accounts, which ties it to {{name}}. Nobody loses their access before an administrator came in that way.',
  movedLinkBefore:
    '{{name}} cannot find your account by an address. Make a link for yourself under Accounts, which ties it to {{name}}. Do it before {{day}}, or this Wica stops for you until you do. You lose nothing.',
  movedAsk:
    'From {{day}}, only {{name}} lets people in, and it cannot find your account by an address. Ask an administrator for a link before that day. You lose nothing.',
  movedAskNow:
    'Only {{name}} lets people in now, and it cannot find your account by an address. Ask an administrator for a link. You lose nothing.',
  signInThere: 'Sign in there',
  openAccounts: 'Open Accounts',

  tabHall: 'Hall',
  tabNewQuestion: 'New quick question',
  tabSignIn: 'Sign in',
  tabModelSignIn: 'Model sign-in',
  tabComeIn: 'Come in',
  tabCopy: 'A Wicamarade to make yours',
  tabSpending: 'Spending',
  tabBank: 'A bank',
  tabPair: 'Pair a machine',
  tabConsent: 'Allow an application',
} as const
