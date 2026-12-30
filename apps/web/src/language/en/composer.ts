// The field a person writes in, and its choice of model.

export const composer = {
  levelOff: 'No reasoning',
  levelMinimal: 'Minimal reasoning',
  levelLow: 'Low reasoning',
  levelMedium: 'Medium reasoning',
  levelHigh: 'High reasoning',
  levelXhigh: 'Extra high reasoning',
  levelMax: 'Maximum reasoning',
  chipOff: 'Off',
  chipMinimal: 'Minimal',
  chipLow: 'Low',
  chipMedium: 'Medium',
  chipHigh: 'High',
  chipXhigh: 'Extra high',
  chipMax: 'Maximum',
  theDefaultModel: 'the default model',
  loadingModels: 'Loading the models',
  default: 'Default',
  changeModel: '{{text}}, through {{provider}}. Change the model.',
  modelNotYours: '{{text}}, through {{provider}}. Only those who manage it change its model.',

  // composer/Attach.tsx
  addAPhotoOrAFile: 'Add a photo or a file',
  takeAPhoto: 'Take a photo',
  photo: 'Photo',
  addedToYourMessage: 'Added to your message',
  takeItOffTheMessage: 'Take it off the message',
  sendWithoutWords: 'Send without words',

  // composer/MessageComposer.tsx
  message: 'Message',
  modelAndReasoning: 'Model and reasoning',
  filterTheModels: 'Filter the models',
  findAModelOrAProvider: 'Find a model or a provider',
  providers: 'Providers',
  nothingMatches: 'Nothing matches.',
  model: 'Model',
  reasoning: 'Reasoning',

  // composer/Passages.tsx
  passageOf: 'Passage of {{name}}: {{begins}}',
  removeThisPassage: 'Remove this passage',
  thisTextCannotBeOpenedHere: 'This text cannot be opened here. These are the words:',
  thisTextIsNotOnThe: 'This text is not on the shelf any more. These were the words:',
  passagesYouCommentOn: 'Passages you comment on',
  theWordsBefore: 'The words before',
  about: 'About {{words}}',

  // voice/Dictate.tsx
  yourBrowserDoesNotLetWica:
    'Your browser does not let Wica use the microphone. Allow it for this page, then try again.',
  nothingWasHeardTryAgainA: 'Nothing was heard. Try again, a little closer.',
  noWordWasHeardTryAgain: 'No word was heard. Try again, a little closer.',
  yourBrowserCouldNotReadWhat:
    'Your browser could not read what it recorded. Try again, or write instead.',
  stopAndWriteItDown: 'Stop and write it down',
  dictate: 'Dictate',
  forgetWhatISaid: 'Forget what I said',
  recording: 'Recording',
  writingDownWhatYouSaid: 'Writing down what you said',

  // voice/Talk.tsx
  talkOutLoud: 'Talk out loud',
  stopTalkingOutLoud: 'Stop talking out loud',
  listening: 'Listening',
  waitingForTheAnswer: 'Waiting for the answer',
  readingTheAnswer: 'Reading the answer',
  stopReadingAndSpeak: 'Stop reading and speak',
  speak: 'Speak',
  noLongerListening: 'No longer listening. {{why}}',
  asksOnTheScreen: '{{who}} asks something. Answer it on the screen.',
  couldNotAnswer: '{{who}} could not answer. The conversation says why.',
  theMicrophoneStopped: 'The microphone stopped.',
  theMessageWasTakenBack: 'The message was cancelled before it left.',
  anotherAnswerIsRead: 'Another answer is being read aloud.',

  // voice/Listen.tsx
  yourBrowserCouldNotPlayThe: 'Your browser could not play the voice.',
  stopReadingItAloud: 'Stop reading it aloud',
  listenToThisAnswer: 'Listen to this answer',
  stop: 'Stop',
  oneMoment: 'One moment…',
  listen: 'Listen',
  modelsOf: '{{provider}} models',
  thisFileRefused: '“{{file}}”: {{why}}',
  filesNeedTheNetwork:
    'Files need the network. Your message stays here, and you can send it once Wica answers.',
} as const
