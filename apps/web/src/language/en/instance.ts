// The settings of this Wica, for its administrators.

export const instance = {
  // What several sections say.
  save: 'Save',
  saved: 'Saved.',
  change: 'Change',
  remove: 'Remove',
  copy: 'Copy',
  setUp: 'Set up',
  advanced: 'Advanced',
  notWorking: 'Not working',
  changeIt: 'Change it',
  /** Where a service answers, under its name. */
  at: 'At {{address}}.',
  address: 'Address',
  apiKey: 'API key, if it needs one',
  giveServiceAddress: 'Give the address of the service.',
  giveModelName: 'Give the name of the model.',
  secretKept: 'One is saved. Leave this empty to keep it.',
  secretLost: 'Wica can no longer read the saved one. Give it again.',
  secretNew: 'Wica encrypts it and never shows it again.',

  // The services that need this Wica to be registered with them.
  clientMissing: 'Register this Wica there to offer {{names}}.',
  clientOffers: 'Offers {{names}}.',
  clientLost: 'Wica can no longer read the client secret. Give it again to offer {{names}}.',
  setUpNamed: 'Set up {{name}}',
  changeNamed: 'Change {{name}}',
  removeNamed: 'Remove {{name}}',
  removeRegistration: 'Remove the registration',
  removeClientAsk:
    'Remove the registration with {{name}}? The accounts people connected through it stop working until it is back.',
  giveClientId: 'Give the client ID.',
  giveClientSecret: 'Give the client secret.',
  clientSaved: 'People can now connect {{names}}.',
  registerWith: 'Register with {{name}}',
  registerHow:
    'On {{name}}’s site, create an OAuth application for this Wica. Where it asks for the address people come back to, give this one:',
  addressCopied: 'The address is copied.',
  copyAddress: 'Copy the address',
  openSite: 'Open {{name}}’s site',
  clientId: 'Client ID',
  clientIdHint: '{{name}} gives it with the secret.',
  clientSecret: 'Client secret',

  // The emails.
  tlsFromStart: 'TLS from the start',
  noEncryption: 'None',
  emailMeanwhile: 'Until then, no email leaves this Wica.',
  emailForSeveral:
    'With an email address of its own, this Wica sends the links that bring people in, and writes to those who asked to be told by email.',
  emailForOne:
    'With an email address to send from, Wica can write to you when a Wicamarade needs you.',
  emailNowhere:
    'Where this Wica runs, nothing can send an email yet. On Cloudflare, add the email binding to its configuration, then come back here.',
  sentByPlatform: 'Sent by the email service where this Wica runs.',
  sentBy: 'Sent by {{host}}.',
  sentByAs: 'Sent by {{host}}, as {{user}}.',
  stopEmails: 'Stop sending emails',
  stopSending: 'Stop sending',
  stopEmailsSeveralAsk:
    'Stop sending emails? The links that bring people in and the notifications by email stop at once. People who have a passkey or a password still come in; for the others, you make a link by hand under Accounts.',
  stopEmailsOneAsk: 'Stop sending emails? Wica stops writing to you by email.',
  emailForm: 'How this Wica sends emails',
  emailSaved: 'Wica sends emails from now on.',
  giveFrom: 'Give the address the emails come from.',
  giveHost: 'Give the name of the email server.',
  from: 'Emails come from',
  fromHint: 'An address, or a name and an address: Wica <wica@example.org>.',
  host: 'Email server',
  hostHint: 'Your email provider calls it the SMTP server, such as smtp.example.org.',
  user: 'Account on this server',
  userHint: 'Often the email address itself. Leave it empty if the server asks for none.',
  userPassword: 'Password of this account',
  encryption: 'Encryption',
  encryptionHint: 'Most servers use STARTTLS. Choose none only for a server on your own network.',
  port: 'Port',
  emailChangesSignIn:
    'Once emails leave, people come in with a link sent to their address, and new accounts are made that way. People who already have a password go on using it.',
  giveTrialAddress: 'Give the address that receives the email.',
  trialSent: 'Sent to {{address}}. If it does not arrive, look among the junk mail.',
  trialTitle: 'See an email arrive',
  trialTo: 'Send a trial email to',
  sendTrial: 'Send a trial',

  // Where the files are kept. A sentence that names a place has one form for where this Wica runs
  // (`Here`) and one for a bucket (`Bucket`).
  placeHere: 'Where this Wica runs',
  placeBucket: 'The bucket {{bucket}}',
  keptHere: 'Files are now kept where this Wica runs.',
  keptBucket: 'Files are now kept in the bucket {{bucket}}.',
  filesOtherServer:
    'No file is lost, but whoever reaches Wica through this server reads that their files are not there.',
  filesMeanwhileHere: 'Until then, files cannot be opened or added. None is lost.',
  filesMeanwhileBucket:
    'Until then, files cannot be opened or added. If the service may only be down, wait: every file is there again once it works.',
  leaveForGood: 'Leave it for good',
  notMoved: 'Not moved',
  filesAbout:
    'The files people and Wicamarades add are kept where this Wica runs, unless you choose an S3 service, which many hosts offer and which holds more.',
  nothingToSet: 'Nothing to set.',
  atRegion: 'At {{address}}, region {{region}}.',
  useS3: 'Use an S3 service',
  keepHereAgain: 'Keep them here again',
  lostWith_one:
    '{{count}} file was lost with the bucket {{bucket}}, which this Wica left. If that service works again, use it here again: Wica finds it.',
  lostWith_other:
    '{{count}} files were lost with the bucket {{bucket}}, which this Wica left. If that service works again, use it here again: Wica finds them.',
  largestFile: 'The largest file',
  leaveService: 'Leave this service',
  leaveIt: 'Leave it',
  loseFiles_one: 'Lose {{count}} file',
  loseFiles_other: 'Lose {{count}} files',
  waitInstead: 'Wait instead if the bucket {{bucket}} may only be down.',
  noneOnlyThere: 'No file is only there, so none is lost.',
  onlyThere_one:
    '{{count}} file is only there. It is lost if you leave, and cannot come back unless the service does.',
  onlyThere_other:
    '{{count}} files are only there. They are lost if you leave, and cannot come back unless the service does.',
  newFilesHere: 'New files are then kept where this Wica runs.',
  newFilesBucket: 'New files are then kept in the bucket {{bucket}}.',
  keepHere: 'Keep the files here',
  copyBack: 'Copy them back',
  copyBackAsk:
    'Copy every file from the bucket {{bucket}} back to where this Wica runs, then stop using the bucket? Check first that there is room for them.',
  personFilesTitle: 'All the files of one person',
  personFiles: 'Megabytes for all the files of one person',
  personFilesHint:
    'Leave it empty for no limit. Past it, a new file is refused and the person is told why. Nothing they already have is erased.',
  fileSize: 'Megabytes for one file',
  fileSizeHint: 'A larger one is refused, and the person is told why. At most 4000.',

  // A change of place that goes on.
  triesAgain: 'Wica tries again by itself.',
  checkingFiles: 'Checking that no file is left behind',
  copied_one: '{{copied}} of {{count}} file copied',
  copied_other: '{{copied}} of {{count}} files copied',
  movesWithout_one: 'Wica changes place in a moment, without {{count}} file that it cannot find.',
  movesWithout_other:
    'Wica changes place in a moment, without {{count}} files that it cannot find.',
  notFound_one: '{{count}} file cannot be found',
  notFound_other: '{{count}} files cannot be found',
  lookedHere_one:
    'Wica looked where this Wica runs and did not find it, so it waits. Start the server that has it, or put it back: Wica looks again by itself. You can also go on without it.',
  lookedHere_other:
    'Wica looked where this Wica runs and did not find them, so it waits. Start the server that has them, or put them back: Wica looks again by itself. You can also go on without them.',
  lookedBucket_one:
    'Wica looked in the bucket {{bucket}} and did not find it, so it waits. Start the server that has it, or put it back: Wica looks again by itself. You can also go on without it.',
  lookedBucket_other:
    'Wica looked in the bucket {{bucket}} and did not find them, so it waits. Start the server that has them, or put them back: Wica looks again by itself. You can also go on without them.',
  copyingHere:
    'Wica copies the files to where this Wica runs, and changes place a minute after the last one is there. Every file still opens meanwhile, and you may leave this page.',
  copyingBucket:
    'Wica copies the files to the bucket {{bucket}}, and changes place a minute after the last one is there. Every file still opens meanwhile, and you may leave this page.',
  emptying: 'Emptying the former place',
  stillToFind_one: '{{count}} file still to find',
  stillToFind_other: '{{count}} files still to find',
  bringsHere_one:
    'Wica looks for it where this Wica runs, the former place, and brings it as soon as it can. Start the server that has it, or put it back.',
  bringsHere_other:
    'Wica looks for them where this Wica runs, the former place, and brings them as soon as it can. Start the server that has them, or put them back.',
  bringsBucket_one:
    'Wica looks for it in the bucket {{bucket}}, the former place, and brings it as soon as it can. Start the server that has it, or put it back.',
  bringsBucket_other:
    'Wica looks for them in the bucket {{bucket}}, the former place, and brings them as soon as it can. Start the server that has them, or put them back.',
  safeHere: 'Every file is safe where this Wica runs.',
  safeBucket: 'Every file is safe in the bucket {{bucket}}.',
  ifGoneHere: 'If where this Wica runs is gone for good, forget it: the copies in it stay there.',
  ifGoneBucket:
    'If the bucket {{bucket}} is gone for good, forget it: the copies in it stay there.',
  arriving_one:
    'Every file is in its new place. {{count}} file began to arrive in the former one before the change, so Wica waits for it, an hour at most.',
  arriving_other:
    'Every file is in its new place. {{count}} files began to arrive in the former one before the change, so Wica waits for them, an hour at most.',
  removingHere:
    'Every file is in its new place. Wica removes the copies left where this Wica runs.',
  removingBucket:
    'Every file is in its new place. Wica removes the copies left in the bucket {{bucket}}.',
  waiting: 'Waiting',
  movingFiles: 'Moving files',
  stopMoving: 'Stop, change nothing',
  goOnWithout_one: 'Go on without it',
  goOnWithout_other: 'Go on without them',
  forgetPlace: 'Forget that place',
  goOnTitle: 'Go on without these files',
  goOn: 'Go on',
  goOnAsk_one:
    'Change place without {{count}} file? Whoever opens it reads that it is not there. Wica keeps looking for it in the former place.',
  goOnAsk_other:
    'Change place without {{count}} files? Whoever opens them reads that they are not there. Wica keeps looking for them in the former place.',
  forgetIt: 'Forget it',
  forgetAsk: 'Forget the former place of the files? The copies in it stay there.',
  forgetLoses_one: '{{count}} file that only it holds will be lost to Wica for good.',
  forgetLoses_other: '{{count}} files that only it holds will be lost to Wica for good.',
  forgetArriving_one: '{{count}} file still on the way there will have to be added again.',
  forgetArriving_other: '{{count}} files still on the way there will have to be added again.',

  // The form of an S3 service.
  giveBucket: 'Give the name of the bucket.',
  giveAccessKeyId: 'Give the access key ID.',
  giveSecretKey: 'Give the secret access key.',
  bucketForm: 'An S3 service for the files',
  copyThere: 'Copy the files there',
  newKeyUsed: 'Wica uses the new key.',
  bucketWorks: 'The bucket works, and Wica uses it.',
  endpoint: 'Address of the service',
  endpointHint:
    'Such as https://s3.eu-west-3.example.org. Write {bucket} where the name of the bucket goes, if your host puts it in the address.',
  bucket: 'Bucket',
  region: 'Region',
  regionHint: 'Such as eu-west-3. Leave it empty if your host names none.',
  accessKeyId: 'Access key ID',
  secretKey: 'Secret access key',
  bucketTried:
    'Wica first writes, reads and removes a small file there. Nothing changes if that fails.',

  // The search by meaning.
  searchMeanwhile: 'Until then, Wicamarades search by words only.',
  searchAbout:
    'Wicamarades find what was said before by its words. With the service you set here, they also find it when other words were used. That service receives what people and Wicamarades wrote.',
  searchForm: 'The service that searches by meaning',
  searchSaved: 'Wicamarades search by meaning from now on.',
  priceWrong: 'The price is a number of dollars, 0 or more.',
  searchAddressHint:
    'Of a service that speaks OpenAI’s embeddings API, such as https://api.example.org/v1.',
  searchModel: 'Embeddings model',
  searchPrice: 'What a million tokens cost, in dollars',
  searchPriceHint:
    'Leave it empty if you do not know: it then shows as an unknown price, and never as nothing.',
  stopSearch: 'Stop searching by meaning',
  stopSearching: 'Stop searching',
  stopSearchAsk: 'Stop searching by meaning? Wicamarades go on finding what was said by its words.',

  // The limits that are not about money.
  dailyWakes: 'Times a Wicamarade may wake a day',
  dailyWakesHint:
    'It wakes by itself for what it planned or watches for. Past this number it waits until the next day, unless it has a limit of its own.',
  visitorMessages: 'Messages a visitor may send a day',
  visitorMessagesHint:
    'A visitor writes without an account. With 0, only people with an account write.',
  giveWhole: 'Give a whole number from {{min}} to {{max}}.',

  // How people come in.
  wayNoEmail:
    'Wica lets people in itself, with a passkey or a password. It sends no email yet, so someone who loses both needs a link from you.',
  wayEmail: 'Wica lets people in itself: with a link sent by email, a passkey or a password.',
  setUpEmails: 'Set up emails',
  companyInstead: 'Use the accounts of your company instead',
  companyHow:
    'Wica can leave sign-in to an SSO that speaks OpenID Connect, such as Keycloak or Zitadel. Whoever runs the server sets <c>WICA_SIGN_IN</c> to <c>sso</c> with its address, and starts Wica again. People keep their account when both know the same confirmed email address, or with a link you give them. Once an administrator came in that way, the others have two weeks to do it.',
  ssoMeanwhile: 'Until then, some people or all of them cannot come in.',
  ssoAbout:
    'People sign in through the SSO of your company. The server of this Wica chose it when it started, so it changes there, not here.',
  ssoAddress: 'Address of the SSO',
  ssoClient: 'Client identifier',
  ssoReturn: 'Return address, which the SSO asks for',

  // The directory of a company.
  directory: 'Company directory',
  directoryAbout:
    'Without it, Wica asks the SSO every hour whether each person still has access. With it, your directory creates and removes people as they join and leave (SCIM).',
  connectDirectory: 'Connect the directory',
  directoryAddress: 'Address to give your directory',
  newToken: 'New token',
  disconnect: 'Disconnect',
  makeToken: 'Make a new token',
  makeTokenAsk:
    'Make a new token? The directory stops working with the former one at once, until you give it the new one.',
  disconnectDirectory: 'Disconnect the directory',
  disconnectDirectoryAsk:
    'Disconnect the directory? The people it made stay, and go on signing in through the SSO.',
  directoryToken: 'The token of your directory',
  copyToken: 'Copy this token into your directory now. Wica will not show it again.',
  copiedIt: 'I copied it',
  cannotSignIn: 'If people your directory sent cannot sign in',
  samePerson:
    'Your directory gives each person an identifier, which it sends to Wica as <c>externalId</c>. The SSO must say the same identifier when that person signs in. Most say it in the claim <c>sub</c>. Some say it in another one: the page of your SSO about its ID tokens names it.',
  claim: 'Claim that holds the identifier',
  claimHint: 'It has to name one person for good, unlike a name or an email address.',
  saveClaim: 'Save the claim',
  giveGroup: 'Write the name of the group.',
  giveOrganization: 'Write the organization.',
  groups: 'What each group gives',
  groupsAbout:
    'A group of your directory can give its members a role in an organization. In such an organization, the directory alone decides who is a member.',
  roleIn: '{{role}} in {{organization}}',
  group: 'Group of the directory',
  organization: 'Organization',
  organizationHint: 'Its identifier, such as sales. Wica creates it if it does not exist.',
  role: 'Role',
  addGroup: 'Add the group',

  // How Wica tells visitors apart.
  visitors: 'How Wica tells visitors apart',
  unknownVisitors: 'Unknown visitors',
  proxySilent:
    'The proxy you set no longer says who opened this page. Everyone who comes this way looks the same to Wica.',
  addressUnseen:
    'Wica does not see where you come from. Everyone who comes this way looks the same to it.',
  addressPrivate:
    'You come to this Wica from {{address}}, an address inside a private network. If other people come from the internet, they all have this same address for Wica.',
  unknownRisk:
    'One stranger who tries many passwords can then keep everyone from using theirs on a new device. Links, passkeys and devices already known go on working.',
  unknownRemedy:
    'If only people of your own network open this Wica, there is nothing to do. If it is behind a proxy, such as nginx or Traefik, tell Wica which one. If it runs on Docker in rootless mode, Docker hides the addresses, and its page about rootless mode says how to keep them.',
  setTheProxy: 'Set the proxy',
  changeTheProxy: 'Change the proxy',
  seenAt:
    'Wica sees you at <c>{{address}}</c>, and counts the passwords tried from each address apart. If this is not your address on the internet, a proxy stands in front of this Wica, and you can say here how it names its visitors.',
  proxyHeader: 'The proxy writes them in {{header}}',
  proxies_one: 'One proxy writes in it.',
  proxies_other: '{{count}} proxies write in it.',
  proxiesFrom_one: 'One proxy writes in it, from {{addresses}}.',
  proxiesFrom_other: '{{count}} proxies write in it, from {{addresses}}.',
  setAProxy: 'Set a proxy',
  removeProxy: 'Remove the proxy',
  removeProxyAsk:
    'Stop reading who visitors are from the proxy? Wica then sees the address of the proxy for everyone who comes through it.',
  proxyForm: 'The proxy in front of this Wica',
  proxySaved: 'Wica reads who visitors are from the proxy.',
  giveHeader: 'Give the name of the header.',
  header: 'Header with the address of the visitor',
  headerHint:
    'Most proxies write X-Forwarded-For. Cloudflare in front of your server writes CF-Connecting-IP.',
  proxyCount: 'Proxies one behind the other',
  proxyCountHint:
    'Without counting the one that comes with Wica. With too small a number, everyone has the address of a proxy. With too large a one, a visitor can choose the address Wica sees.',
  proxyAddresses: 'Addresses of the proxy',
  proxyNeeded:
    'Needed when the proxy is on the internet. This page came to Wica from {{address}}. Ranges such as 203.0.113.0/24 work too.',
  proxyOptional:
    'Only for a proxy on the internet. Leave it empty for one on the network of this Wica.',
  tryIt: 'Try it',
  wouldSee:
    'With this, Wica sees you at <c>{{address}}</c>. Save it if this is your own address. If it is the one of a proxy, raise the number.',
  proxyWarning:
    'Set this only if everyone comes through the proxy. Someone who reaches this Wica without it could write any address in that header.',

  // A model of this Wica.
  ownModel: 'A model of this Wica',
  ownModelMeanwhile: 'Until then, Wicamarades that use it do not answer.',
  ownModelAbout:
    'If you run a model yourself, or rent one for everyone here, people can use it with nothing to connect.',
  setAddress: 'Set its address',
  removeModel: 'Remove the model',
  removeModelAsk:
    'Remove {{model}}? Wicamarades that used it take another model they reach, or stop answering until one is connected.',
  theModel: 'the model',
  priceInput: 'What it reads',
  priceOutput: 'What it writes',
  priceCacheRead: 'What it reads again',
  priceCacheWrite: 'What it keeps to read again',
  ownModelForm: 'The model of this Wica',
  ownModelSaved: 'Everyone can use this model from now on.',
  giveModelAddress: 'Give the address of the model.',
  pricesWrong: 'Give all four prices, each a number of dollars, 0 or more, or none of them.',
  ownModelAddressHint:
    'Of a server that speaks the Open Responses API, such as https://models.example.org/v1.',
  modelName: 'Name of the model',
  modelNameHint: 'As its server names it.',
  costs: 'What it costs',
  costsAbout:
    'In US dollars for a million tokens, which is about 750,000 words. The spending limits count with these. Leave all four empty if you do not know: what is spent then shows as an unknown price, and nobody held to a limit can use this model. 0 is for what costs nothing.',
  costsInvented:
    'Wica once wrote $1 everywhere when nobody gave a price. If that is not what this model costs, change it, or empty all four.',

  // The providers people may connect.
  offered: 'What people may connect',
  offeredAbout:
    'People and organizations connect their own access to these providers. One you turn off is used by nobody, and what was connected comes back if you turn it on again.',
  conditioned: 'Two subscriptions are open only to some Wicas:',
  subscriptions:
    'Two subscriptions can write your replies only under a condition of their provider. Once turned on, connect yours in Models.',

  // The registration that links Claude organizations.
  billingClientId: 'Client ID of the OAuth app',
  billingRule: 'Federation rule',
  billingOrganization: 'Organization of the operator',
  billingAccount: 'Service account',
  billingWorkspace: 'Workspace, if the rule covers several',
  linked: 'Linked Claude organizations',
  linkedAbout:
    'People link their Claude organization, which Anthropic then bills for what they use here.',
  linkedForm: 'The registration with Anthropic',
  linkedSaved: 'People can link their Claude organization.',
  giveFour: 'Give the four identifiers of the registration.',
  setRegistration: 'Set the registration',
  changeRegistration: 'Change the registration',
  removeLinkedAsk:
    'Stop offering people to link their Claude organization? Those who linked one stop reaching its models.',
} as const
