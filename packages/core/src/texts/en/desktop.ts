// The application on a computer: its pages, its icon near the clock, its notifications and its
// commands for a terminal.

export const desktop = {
  // Where Wica lives
  chooseTitle: 'Where Wica lives',
  chooseLead:
    'Your Wicamarades need a place to live. You can change it later, and each place keeps its own conversations.',
  linked:
    'The link you opened leads to a Wica that you have not chosen, at {{address}}. Choose it below only if you know who keeps it.',
  onlineTitle: 'Wica online',
  onlineText:
    'You find the same Wicamarades here, on your phone and on any other computer. They keep working when this computer is off. You sign in with your email.',
  onlineUse: 'Use Wica online',
  hereTitle: 'This computer',
  hereText:
    'Wica keeps everything here, and you do not sign in. Your Wicamarades work while this computer is on, and you do not reach them from your phone.',
  hereUse: 'Use this computer',
  otherTitle: 'Another Wica',
  otherText: 'Someone you know, or the place you work at, keeps a Wica and gave you its address.',
  otherAddress: 'Address',
  otherUse: 'Open this Wica',
  keepPresent: 'Keep the present one',

  // What is wrong with an address
  notAnAddress: 'Write an address, such as wica.example.org.',
  unreachable: 'Nothing answers at this address. Check it, and that this computer is online.',
  notWica: 'Something answers at this address, but it is not Wica. Check the address.',

  // A question of a Wicamarade
  askedFrom: 'on this computer',
  askedTitle: 'A Wicamarade asks to use this computer',
  allowOnce: 'Allow this time',
  refuse: 'Refuse',
  onceAndForAll: 'Or decide once and for all: {{what}}',
  allowAlways: 'Always allow',
  refuseAlways: 'Always refuse',
  coversChange: 'read and change files in {{path}}',
  coversRead: 'read files in {{path}}',
  coversAnything: 'anything in {{path}}',
  coversProgram: 'use the program {{name}}',
  coversTools: 'use the tools of {{name}}',
  coversConnect: 'connect to {{address}} from this computer',

  // The microphone, for a Wica elsewhere
  microphoneTitle: 'A Wica asks',
  microphoneAsk: 'A Wica asks to use your microphone',
  microphoneText:
    'It can then listen whenever its window is open. You can change your answer in the settings of this computer.',
  microphoneAllow: 'Allow',
  microphoneRefuse: 'Refuse',
  dictation: 'Dictation',
  dictationAllow: 'Let this Wica use the microphone',
  dictationHint: '{{address}} listens while you dictate a message. Off, you cannot dictate there.',

  // Quitting
  quitTitle: 'Quit Wica',
  quitElsewhere:
    'Reminders will not ring on this computer any more, and your Wicamarades will not reach it. They keep working elsewhere.',
  quitHere:
    'Your reminders will not ring any more, and your Wicamarades stop working. What was due meanwhile is done when you open Wica again.',
  quit: 'Quit',
  quitKeep: 'Keep it running',

  // Why Wica is stopped
  stoppedTitle: 'wica is stopped',
  otherRuns: 'The wica command already runs on this computer. Stop it, then open Wica again.',
  databaseInUse:
    'Another program has the conversations of this computer open, such as an earlier Wica. Stop it, then open Wica again.',
  databaseNewer:
    'A later version of Wica wrote the conversations of this computer. Update this application to open them.',
  copyFailed:
    'Wica makes a copy of your conversations before it changes how they are kept, and could not write it in {{folder}}. Nothing was changed. Check that the disk has room, then open Wica again.',

  // How this computer stands
  runsHere: 'Your Wica runs on this computer, {{computer}}.',
  runsAt: 'Your Wica is at {{host}}.',
  reachedAs: 'Your Wicamarades reach this computer under the name {{computer}}.',
  connecting: 'Wica connects to this computer.',
  notYet:
    'Your Wicamarades cannot use this computer yet. Connect it, then accept it in the window of Wica.',
  connect: 'Connect this computer',
  accept: 'Accept this computer in the window of Wica. Its code there is {{code}}.',
  copyKept: 'A copy of your conversations as they were before this version is in {{path}}.',
  openWica: 'Open Wica',
  chooseAnother: 'Choose another Wica',

  // What the Wicamarades use here
  usedHere: 'What your Wicamarades use here',
  noFolder: 'No folder of this computer is open to them.',
  folderChange: '{{path}} to read and change',
  folderRead: '{{path}} to read',
  close: 'Close',
  closeOne: 'Close {{path}}',
  addRead: 'Folder to read',
  addReadHint: 'Choose a folder they read, without changing it',
  addChange: 'Folder to change',
  addChangeHint: 'Choose a folder where they read, change and delete files',
  commands: 'Let them run commands',
  commandsHint:
    'They can then do all that the account {{account}} can: read, change or delete any of its files, those of Wica included.',
  commandsHintUnknown:
    'They can then do all that the account of this session can: read, change or delete any of its files, those of Wica included.',

  // The applications of this computer
  computerTitle: 'Use this computer',
  computerAsk: 'May your Wicamarades use its applications, as you do with a mouse?',
  useNone: 'No',
  useNoneHint: 'They see none of your windows.',
  useSome: 'Only these applications',
  useSomeHint:
    'They see the windows of these applications, click and write in them, and can open them. With a file manager or a terminal, that is all of your files.',
  useAll: 'All of them, without asking me',
  useAllHint:
    'They act as you in every application, on any account you are signed in to. A page or a message they read there may try to mislead them. Only the windows of Wica stay out of their reach.',
  chooseOne: 'Choose at least one: until then they use none.',
  remove: 'Remove',
  removeOne: 'Remove {{name}}',
  addApplication: 'Add an application',
  notInList: 'An application that is not in the list cannot be allowed alone.',
  applicationGone: 'This application is no longer on this computer.',
  notAnApplication: 'This file is not an application.',
  cannotDo: 'This is not something Wica can do.',
  restarted: 'Wica had to start again. Try once more.',
  notRunning: 'Wica does not run now.',

  // When Wica runs
  whenRuns: 'When Wica runs',
  startWith: 'Start with the computer',
  startWithHint:
    'Wica starts without a window, and its icon shows near the clock. Off, your reminders ring only after you open it.',

  // The titles of the windows, and the icon near the clock
  settings: 'Settings of this computer',
  asksTitle: 'A Wicamarade asks',
  statusNone: 'Not set up yet',
  statusFailed: 'Stopped: open it to see why',
  statusStarting: 'Starting',
  statusHere: 'Running on this computer',
  statusConnected: 'Connected to {{host}}',
  statusTrying: 'Trying to reach {{host}}',
  statusNotConnected: 'Not connected to {{host}} yet',
  tip: 'Wica: {{status}}',

  // The notifications
  staysTitle: 'Wica keeps running',
  staysText: 'Its icon near the clock opens it again. To stop it, choose Quit Wica there.',
  missedTitle: 'Something waits for you in Wica',
  missedText: 'Press to see it.',
  gatheredTitle: '{{name}} has {{things}} things for you',
  gatheredText: 'Press to open the newest.',

  // The commands for a terminal
  usage: `Usage: wica [command]

  wica                                    opens the application
  wica acp [--server <address>]           serves the editor that starts it, through
                                          the Agent Client Protocol, with the Wica
                                          of the application or the one given
  wica login <address> [--no-browser]     signs the command line in to a Wica, so
                                          that wica acp reaches it
  wica help                               prints this help
  wica --version                          prints the version`,
  mistake: 'wica: {{what}} See: wica help',
  mistakeAcp: 'wica acp takes --server <address> and nothing else.',
  mistakeLogin: 'wica login takes the address of a Wica, such as https://wica.example.',
  mistakeCommand: 'there is no command {{command}}.',
  serverSilent: '{{address}} does not answer. Check the address, and that this computer is online.',
  serverNotWica: 'No Wica is at {{address}}. Check the address.',
  editorStart: 'Open Wica on this computer',
  editorPair: 'Connect it in Wica, in the settings of this computer',
  editorChoose: 'Open Wica on this computer and choose where it lives first.',
  editorNotStarted: 'Wica did not start on this computer. Open it to see why.',
} as const
