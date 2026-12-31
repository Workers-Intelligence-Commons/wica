// The notifications Wica sends (ADR 0077): their title and text by email and ntfy, then the
// shorter words a browser shows, which never tell what was said.

export const notices = {
  newsTitle: '{{name}} tells you something',
  newsText: 'Open Wica to read it.',
  questionTitle: '{{name}} asks you',
  questionText: 'It waits for your answer.',
  permissionTitle: '{{name}} waits for you',
  permissionText: 'It asks permission to use {{tools}}.',
  checkText: 'Its check “{{note}}” needs your agreement: {{services}}.',
  couldNotTitle: '{{name}} could not go on',
  couldNotText: 'Wica could not run the agent: {{failure}}.',
  stoppedTitle: '{{name}} stopped',
  stoppedText: 'A model call failed: {{error}}',
  pausedTitle: '{{name}} paused',
  pausedText_one: 'The agent made {{count}} model call for one input and waits to be resumed.',
  pausedText_other: 'The agent made {{count}} model calls for one input and waits to be resumed.',
  stuckTitle: '{{name}} is stuck',
  stuckText: 'The last step no longer fits the model; stop it or give it a larger model.',
  and: '{{names}} and {{last}}',
  heldTitle: '{{names}} wait for you',
  heldText: 'They answered each other many times without you, and go on once you let them.',
  testTitle: 'Notifications work here',
  testText: 'You asked Wica for this test.',

  shownNewsText: 'Press to read it.',
  shownQuestionTitle: '{{name}} asks you something',
  shownAnswerText: 'Press to answer.',
  shownPermissionTitle: '{{name}} asks for your permission',
  shownHeldTitle: 'Your Wicamarades wait in {{name}}',
  shownHeldText: 'Press to let them go on.',
  shownStoppedText: 'Press to see why.',
} as const
