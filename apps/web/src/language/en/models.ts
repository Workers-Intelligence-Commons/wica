// The models of the settings, and what pays for them.

export const models = {
  // The providers, their keys and their sign-in.
  yoursAlone: 'Connect the providers whose models write your replies.',
  yours:
    'Connect the providers whose models write your replies. Yours come first, then those this Wica gives everyone.',
  ofOrganization:
    'Access to models that {{name}} pays for. Wicamarades that work for {{name}} use it, and so do its members when they start a conversation for {{name}}.',
  ofWica:
    "Access to models that everyone on this Wica can use, after their own access and their organization's.",
  testReplies: 'Replies written in advance, to try Wica for free.',
  ready: 'Ready on this Wica: nothing to connect.',
  alwaysOn: 'Always on.',
  keySince: 'Connected with an API key on {{date}}.',
  planSince: 'Your plan, connected on {{date}}.',
  signedInSince: 'Signed in on {{date}}.',
  withdrawn: 'No longer offered here',
  withdrawnWhy:
    'This Wica stopped offering these providers, so none of their models answers. It still keeps the key or the sign-in you gave, until you disconnect it.',
  keptSince: 'Kept since {{date}}.',
  servers: 'Your own model servers',
  serversWhat:
    'A model server runs models on a computer of yours, such as llama.cpp or vLLM. Wica reaches it at its address, or through one of your machines when only that machine can reach it.',
  addServer: 'Add a model server',
  removeServer: 'Remove the server',
  removeServerAsk:
    'Remove {{name}}? Your conversations and Wicamarades stop using its models. The server itself keeps running.',
  disconnectAsk:
    'Disconnect {{name}}? Your conversations and Wicamarades stop using it, unless this Wica or an organization gives access to it.',
  loading: 'Loading your models',
  loadingOf: 'Loading the models of {{name}}',
  loadingHere: 'Loading the models of this Wica',
  replaceKey: 'Replace the key',
  addKey: 'Add an API key',
  pasteFirst: 'Paste a key before you connect.',
  keyWarning:
    "{{name}} took the key, but the model Wica tried could not answer: {{warning}} Turn on the models you want on {{name}}'s side.",
  addKeyFor: 'Add an API key for {{name}}',
  createKey: 'Create a key on {{name}}’s site',
  key: 'API key',
  keyHint: 'Create a key on {{name}}’s site, then paste it here. Wica never shows it again.',
  keyPaste: 'Paste it here. Wica never shows it again.',
  connect: 'Connect',
  keyRefused:
    '{{provider}} refused this key. Check that you copied all of it, or create a new one.',
  keyUnchecked: 'Wica could not reach {{provider}} to check this key. Try again in a moment.',
  signInTo: 'Sign in to {{name}}',
  signInOn: "Sign in on {{name}}'s page. Wica connects it once you come back here.",
  openPage: "Open {{name}}'s page",
  typeCode: "Open {{name}}'s page and type this code:",
  copyCode: 'Copy the code',
  codeWorks_one: 'This code works for {{count}} minutes.',
  codeWorks_other: 'This code works for {{count}} minutes.',
  send: 'Send',
  waiting: 'Waiting for {{name}}',
  connected: '{{name}} is connected.',
  aboutSubscriptions: 'about subscriptions',
  understood: 'I understand',
  done: 'Done',
  startAgain: 'Start again',
  serverDirect: '{{address}}, reached directly.',
  serverDirectKey: '{{address}}, reached directly, with a key.',
  serverThrough: '{{address}}, reached through {{machine}}.',
  serverThroughKey: '{{address}}, reached through {{machine}}, with a key.',
  serverMissing: 'Give the server a name and its address.',
  serverNameHint: 'How you will recognize its models, such as Llama at home.',
  address: 'Address',
  addressHint: 'The address of its API, such as http://192.168.1.20:8080/v1.',
  speaks: 'It speaks',
  speaksHint: 'llama.cpp, vLLM and Ollama speak Chat Completions.',
  reaches: 'Wica reaches it',
  reachesHint: 'Through a machine when the server is on a network only that machine reaches.',
  directly: 'Directly',
  through: 'Through {{name}}',
  serverKey: 'Key',
  serverKeyHint: 'Only if the server asks for one. Wica never shows it again.',
  serverRefused: 'The server refused this key.',
  serverUnreached:
    'Wica could not reach a model server at this address. Check the address, and that the server runs.',
  serverUnreachedBy:
    '{{machine}} could not reach a model server at this address. Check the address, that the server runs, and that {{machine}} is online.',
  serverAddressWrong:
    'This address cannot be a model server’s. It starts with http:// or https:// and holds no key.',

  // The model used by default.
  defaultYours:
    'Your Wicamarades that have no model of their own answer with this one. Picking a model in a Wicamarade’s room gives that Wicamarade its own.',
  defaultOf: 'The Wicamarades of {{name}} that have no model of their own answer with this one.',
  defaultHere:
    'Wicamarades with no model of their own, whose person or organization chose none, answer with this one.',
  untilWica: 'Until you pick one, this Wica chooses it.',
  untilFirst: 'Until you pick one, the first model that this Wica gives everyone answers.',
  nobodyChose: 'Nobody chose one, so the first model that {{name}} or this Wica reaches answers.',
  nobodyChoseYours: 'Nobody chose one, so the first model you or this Wica reach answers.',
  noModel:
    'No access reaches a model yet, so the Test provider answers with replies written in advance.',
  defaultTitle: 'Model used by default',
  defaultLoading: 'Loading the model used by default',
  letWica: 'Let Wica choose',
  signInWith: 'Sign in with {{name}}',
} as const
