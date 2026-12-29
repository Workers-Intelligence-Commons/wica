// What the commands print, and what is wrong with their arguments.

export const commands = {
  // The arguments
  mistake: 'wica: {{what}} See: wica help',
  mistakeOf: 'wica: {{what}} See: wica help {{command}}',
  needsAddress: 'wica {{command}} needs the address of a Wica, such as https://wica.example.',
  notAnAddress: '{{value}} is not the address of a Wica: write one such as https://wica.example.',
  needsValue: '{{option}} needs a value.',
  noOptionOf: 'wica {{command}} has no option {{option}}.',
  noArgument: 'wica {{command}} takes no argument {{argument}}.',
  addOrRemove: 'wica folders takes add or remove, not {{word}}.',
  needsPath: 'wica folders {{verb}} needs the path of a folder.',
  versionAlone: '--version takes no argument {{argument}}.',
  noCommand: 'there is no command {{command}}.',
  noOption: 'there is no option {{option}}.',
  helpOne: 'wica help takes one command, not {{word}}.',
  onOrOff: 'wica startup takes on or off, not {{word}}.',

  // The address of a Wica
  placeNotAnAddress: '{{address}} is not an address. Write one such as https://wica.example.',
  placeUnreachable:
    '{{address}} does not answer. Check the address, and that this computer is online.',
  placeNotWica:
    '{{address}} answers, but not as Wica: Wica may be down, a proxy in front of it may not reach it, or the address may be wrong.',

  // The folders
  notAFolder: '{{path}} is not a folder of this computer.',
  notAFolderNear: '{{path}} is not a folder of this computer. Did you mean {{near}}?',
  linkedFolder: '{{path}} leads to another folder. Give that one instead: {{real}}',
  deniedFolder:
    '{{path}} never opens, because Wica keeps its own files there or your settings say so.',
  accountUnknown: 'The system does not say which account wica runs under.',
  nothingOpen: 'No folder is open to your Wicamarades yet. Open one with: wica folders add <path>',
  folderChange: '{{path}} (read and change)',
  folderRead: '{{path}} (read)',

  // The pairing
  againPair: 'run wica pair {{wica}} again',
  approveCode: 'Approve the code {{code}} at: {{url}}',
  codeExpires: 'The code expires in 10 minutes.',
  codeExpiresAt: 'The code expires in {{left}} minutes, at {{until}}. Ctrl-C stops the pairing.',
  pairedConnect: 'This machine is paired with {{wica}}. Connect it with: wica machine',
  paired: 'This machine is paired with {{wica}}.',

  // The connection
  alreadyRuns:
    'This computer already holds its connection (pid {{pid}}). Stop it first, or keep using it.',
  unpaired: 'This computer is not connected to a Wica yet.',
  stopped: 'This computer is one of the machines of {{wica}}, and nothing connects it now.',
  connecting: 'Connecting to {{wica}}.',
  connected: 'Connected to {{wica}}.',

  // The start with the computer
  startsOn: 'This computer connects to its Wica when it starts.',
  startsOff:
    'This computer does not connect to its Wica when it starts. wica startup on changes it.',
  startsUnavailable: 'Nothing here can start the connection with the computer.',
  startsUnpaired: 'This computer is not connected to a Wica yet: run wica pair <address> first.',
  startsStopped: 'This computer no longer connects to its Wica when it starts.',
  startsAtSignIn: 'It starts when you sign in to this computer.',
  startsWithLinger:
    'It starts when you sign in to this computer. For it to start with the computer, run: sudo loginctl enable-linger $USER',
  noSystemd:
    'No systemd of this account answers here, so nothing can start with the computer. Have "wica machine" started by what starts programs on it.',
  notWritten: 'Could not write {{path}} ({{cause}}).',

  // How it stands
  statusStarts: 'It connects when the computer starts.',
  statusStartsNot: 'It does not connect when the computer starts.',
  statusNoFolder: 'No folder is open to your Wicamarades.',
  statusFolders: 'Folders open to your Wicamarades: {{folders}}.',

  // An editor, and a script
  noWicaForEditor: 'This computer is not connected to a Wica: run wica, or give one with --server.',
  editorStart: 'Connect it with: wica startup on',
  editorPair: 'Pair it with: wica pair {{wica}}',
  needTerminal: 'The screens of wica need a terminal. In a script, use the commands of: wica help',

  // What an agent asks, on the terminal
  confirm: 'An agent asks this machine to {{request}}.\nAllow it? [y/N] ',
  ask: 'An agent asks this machine to {{request}}.\nYour settings neither allow nor deny it.\n  y  accept this time\n  a  always accept: adds {{always}} in settings.json\n  n  refuse this time\n  d  always refuse: adds {{never}} in settings.json\nYour answer? [y/a/N/d] ',
  addition: '{{value}} to "{{list}}"',
  and: ' and ',
} as const
