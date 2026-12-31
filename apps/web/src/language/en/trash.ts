// The trash.

export const trash = {
  title: 'Trash',
  loading: 'Loading the trash',
  explained_one:
    'What you delete waits here for {{count}} day, then Wica erases it. Until then you can restore it as it was.',
  explained_other:
    'What you delete waits here for {{count}} days, then Wica erases it. Until then you can restore it as it was.',
  empty: 'The trash is empty.',

  put: 'Put “{{name}}” in the trash',
  putIt: 'Put it in the trash',
  went: '“{{name}}” went to the trash, to be erased on {{date}}.',

  quickQuestion: 'quick question',
  channel: 'channel',
  wicamarade: 'Wicamarade',
  erasedOn: '{{kind}} · erased on {{date}}',

  chosenItems: 'The chosen items',
  selectAll: 'Select all',
  choose: 'Choose what to restore or erase now.',
  chosen_one: '{{count}} of {{all}} chosen',
  chosen_other: '{{count}} of {{all}} chosen',
  restore: 'Restore',
  restoreNamed: 'Restore “{{name}}”',
  eraseNow: 'Erase now',
  failed: 'Wica could not do it for {{names}}. Try again.',

  items_one: '{{count}} item',
  items_other: '{{count}} items',
  erased_one: 'It is erased now, with every message. You cannot get it back.',
  erased_other: 'They are erased now, with every message. You cannot get them back.',
  endsTimers:
    'A Wicamarade erased also ends its timers and the addresses other services wake it through.',

  inTheTrash: 'in the trash',
  conversationUntil:
    'This conversation is in the trash. Wica erases it on {{date}}, unless you restore it.',
  conversationSoon: 'This conversation is in the trash. Wica erases it unless you restore it.',
  wicamaradeUntil:
    'This Wicamarade is in the trash. Wica erases it on {{date}}, unless you restore it.',
  wicamaradeSoon: 'This Wicamarade is in the trash. Wica erases it unless you restore it.',

  otherName: 'Restore under another name',
  nameTaken:
    'Another of your Wicamarades is now named “{{name}}”. Give this one another name to restore it.',
  newName: 'New name',
} as const
