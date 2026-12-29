// What each service of Wica says when a Wicamarade uses it (ADR 0056): in the past once it ran, in
// the present while it runs or asks. A test keeps one for every service a Wicamarade can reach.

import type { IconName } from '@workers-intelligence-commons/icons'

export type ToolSaid = {
  readonly done: string
  readonly doing: string
  readonly icon: IconName
}

export const SERVICE_WORDS: Readonly<Record<string, ToolSaid>> = {
  list_all_organizations: {
    done: 'Looked at the organizations',
    doing: 'Looking at the organizations',
    icon: 'buildings',
  },
  create_organization: {
    done: 'Created an organization',
    doing: 'Creating an organization',
    icon: 'buildings',
  },
  read_organization: {
    done: 'Looked at an organization',
    doing: 'Looking at an organization',
    icon: 'buildings',
  },
  list_candidates: {
    done: 'Looked for people to add',
    doing: 'Looking for people to add',
    icon: 'users',
  },
  set_spending_limit: {
    done: 'Set a spending limit',
    doing: 'Setting a spending limit',
    icon: 'coins',
  },
  read_instance_limits: {
    done: 'Looked at the spending limits',
    doing: 'Looking at the spending limits',
    icon: 'coins',
  },
  read_organization_limits: {
    done: 'Looked at the spending limits',
    doing: 'Looking at the spending limits',
    icon: 'coins',
  },
  list_administrators: {
    done: 'Looked at who runs this Wica',
    doing: 'Looking at who runs this Wica',
    icon: 'users',
  },
  read_sign_up: { done: 'Looked at who may join', doing: 'Looking at who may join', icon: 'users' },
  list_account_requests: {
    done: 'Looked at who asks for an account',
    doing: 'Looking at who asks for an account',
    icon: 'users',
  },
  list_accounts: {
    done: 'Looked at the accounts',
    doing: 'Looking at the accounts',
    icon: 'users',
  },
  erase_account: {
    done: 'Deleted an account for good',
    doing: 'Deleting an account for good',
    icon: 'trash',
  },
  list_programs: {
    done: 'Looked at the programs connected to Wica',
    doing: 'Looking at the programs connected to Wica',
    icon: 'key',
  },
  read_key_credit: {
    done: 'Looked at the credit left on a key',
    doing: 'Looking at the credit left on a key',
    icon: 'coins',
  },
  list_banks: {
    done: 'Looked at the banks',
    doing: 'Looking at the banks',
    icon: 'coins',
  },
  read_bank: { done: 'Looked at a bank', doing: 'Looking at a bank', icon: 'coins' },
  remove_bank: { done: 'Removed a bank', doing: 'Removing a bank', icon: 'coins' },
  read_payer: {
    done: 'Looked at what pays',
    doing: 'Looking at what pays',
    icon: 'coins',
  },
  read_spending: {
    done: 'Looked at what you spend',
    doing: 'Looking at what you spend',
    icon: 'coins',
  },
  rename_person: { done: 'Changed your name', doing: 'Changing your name', icon: 'user-circle' },
  list_ways_in: {
    done: 'Looked at how you sign in',
    doing: 'Looking at how you sign in',
    icon: 'key',
  },
  remove_passkey: {
    done: 'Removed one of your passkeys',
    doing: 'Removing one of your passkeys',
    icon: 'key',
  },
  remove_password: {
    done: 'Removed your password',
    doing: 'Removing your password',
    icon: 'key',
  },
  list_other_access: {
    done: 'Looked at what has access to your account',
    doing: 'Looking at what has access to your account',
    icon: 'key',
  },
  list_api_keys: { done: 'Looked at your keys', doing: 'Looking at your keys', icon: 'key' },
  rename_api_key: { done: 'Renamed a key', doing: 'Renaming a key', icon: 'key' },
  read_access: {
    done: 'Looked at who can open something of yours',
    doing: 'Looking at who can open something of yours',
    icon: 'users',
  },
  list_shared_with_me: {
    done: 'Looked at what is shared with you',
    doing: 'Looking at what is shared with you',
    icon: 'users',
  },
  read_permissions: {
    done: 'Looked at what is allowed',
    doing: 'Looking at what is allowed',
    icon: 'list-checks',
  },
  list_my_machines: {
    done: 'Looked at your machines',
    doing: 'Looking at your machines',
    icon: 'desktop-tower',
  },
  remove_machine: { done: 'Removed a machine', doing: 'Removing a machine', icon: 'desktop-tower' },
  list_endpoints: {
    done: 'Looked at your machines',
    doing: 'Looking at your machines',
    icon: 'desktop-tower',
  },
  add_endpoint: {
    done: 'Added a server to your machines',
    doing: 'Adding a server to your machines',
    icon: 'desktop-tower',
  },
  remove_endpoint: {
    done: 'Removed a server from your machines',
    doing: 'Removing a server from your machines',
    icon: 'desktop-tower',
  },
  list_local_servers: {
    done: 'Looked at the programs on your machines',
    doing: 'Looking at the programs on your machines',
    icon: 'desktop-tower',
  },
  set_local_server: {
    done: 'Set up a program on a machine',
    doing: 'Setting up a program on a machine',
    icon: 'desktop-tower',
  },
  remove_local_server: {
    done: 'Removed a program from a machine',
    doing: 'Removing a program from a machine',
    icon: 'desktop-tower',
  },
  list_skills: { done: 'Looked at your skills', doing: 'Looking at your skills', icon: 'scroll' },
  create_skill: { done: 'Wrote a skill', doing: 'Writing a skill', icon: 'scroll' },
  update_skill: { done: 'Changed a skill', doing: 'Changing a skill', icon: 'scroll' },
  delete_skill: { done: 'Deleted a skill', doing: 'Deleting a skill', icon: 'scroll' },
  list_connectors: { done: 'Looked at your tools', doing: 'Looking at your tools', icon: 'plug' },
  list_known_services: {
    done: 'Looked at the services you can connect',
    doing: 'Looking at the services you can connect',
    icon: 'plug',
  },
  connect_service: { done: 'Connected a service', doing: 'Connecting a service', icon: 'plug' },
  update_connector: {
    done: 'Changed a connected service',
    doing: 'Changing a connected service',
    icon: 'plug',
  },
  remove_connector: {
    done: 'Disconnected a service',
    doing: 'Disconnecting a service',
    icon: 'plug',
  },
  add_connector_account: {
    done: 'Added an account to a service',
    doing: 'Adding an account to a service',
    icon: 'plug',
  },
  rename_connector_account: {
    done: 'Renamed an account of a service',
    doing: 'Renaming an account of a service',
    icon: 'plug',
  },
  remove_connector_account: {
    done: 'Removed an account of a service',
    doing: 'Removing an account of a service',
    icon: 'plug',
  },
  sign_in_connector_account: {
    done: 'Signed in to a service',
    doing: 'Signing in to a service',
    icon: 'plug',
  },
  give_connector_key: {
    done: 'Gave a service its key',
    doing: 'Giving a service its key',
    icon: 'key',
  },
  sign_out_connector_account: {
    done: 'Signed out of a service',
    doing: 'Signing out of a service',
    icon: 'plug',
  },
  read_account: {
    done: 'Looked at your account',
    doing: 'Looking at your account',
    icon: 'user-circle',
  },
  set_language: {
    done: 'Changed the language',
    doing: 'Changing the language',
    icon: 'question',
  },
  list_buttons: { done: 'Read your buttons', doing: 'Reading your buttons', icon: 'list' },
  make_button: { done: 'Made a button', doing: 'Making a button', icon: 'plus' },
  change_button: { done: 'Changed a button', doing: 'Changing a button', icon: 'pencil-simple' },
  remove_button: { done: 'Removed a button', doing: 'Removing a button', icon: 'trash' },
  set_text_size: {
    done: 'Changed the size of the text',
    doing: 'Changing the size of the text',
    icon: 'eye',
  },
  set_theme: { done: 'Changed the theme', doing: 'Changing the theme', icon: 'circle-half' },
  finish_setup: { done: 'Finished the setup', doing: 'Finishing the setup', icon: 'check-circle' },
  delete_my_account: {
    done: 'Deleted your account',
    doing: 'Deleting your account and everything in it, for good',
    icon: 'trash',
  },
  list_accepted_texts: {
    done: 'Looked at the texts you accepted',
    doing: 'Looking at the texts you accepted',
    icon: 'file-text',
  },
  export_my_data: {
    done: 'Prepared a copy of your data',
    doing: 'Preparing a copy of your data',
    icon: 'download-simple',
  },
  list_texts_to_accept: {
    done: 'Looked for texts to accept',
    doing: 'Looking for texts to accept',
    icon: 'file-text',
  },
  accept_text: {
    done: 'Accepted a text for you',
    doing: 'Accepting a text for you',
    icon: 'file-text',
  },
  list_models: { done: 'Looked at the models', doing: 'Looking at the models', icon: 'brain' },
  read_default_model: {
    done: 'Looked at the model used by default',
    doing: 'Looking at the model used by default',
    icon: 'brain',
  },
  set_default_model: {
    done: 'Set the model used by default',
    doing: 'Setting the model used by default',
    icon: 'brain',
  },
  list_model_access: {
    done: 'Looked at your models',
    doing: 'Looking at your models',
    icon: 'brain',
  },
  connect_model_key: {
    done: 'Connected a model with a key',
    doing: 'Connecting a model with a key',
    icon: 'brain',
  },
  disconnect_model: { done: 'Disconnected a model', doing: 'Disconnecting a model', icon: 'brain' },
  sign_in_to_model: {
    done: 'Signed in to a model provider',
    doing: 'Signing in to a model provider',
    icon: 'brain',
  },
  add_model_server: { done: 'Added a model server', doing: 'Adding a model server', icon: 'brain' },
  remove_model_server: {
    done: 'Removed a model server',
    doing: 'Removing a model server',
    icon: 'brain',
  },
  list_agents: {
    done: 'Looked at your Wicamarades',
    doing: 'Looking at your Wicamarades',
    icon: 'users',
  },
  read_agent: { done: 'Looked at a Wicamarade', doing: 'Looking at a Wicamarade', icon: 'users' },
  write_to_agent: {
    done: 'Wrote to a Wicamarade',
    doing: 'Writing to a Wicamarade',
    icon: 'paper-plane-right',
  },
  create_channel: { done: 'Made a channel', doing: 'Making a channel', icon: 'users' },
  change_channel: { done: 'Changed a channel', doing: 'Changing a channel', icon: 'users' },
  let_agents_go_on: {
    done: 'Let the Wicamarades go on',
    doing: 'Letting the Wicamarades go on',
    icon: 'users',
  },
  arrange_conversation: {
    done: 'Arranged your list',
    doing: 'Arranging your list',
    icon: 'list',
  },
  put_away_agent: {
    done: 'Put a Wicamarade away',
    doing: 'Putting a Wicamarade away',
    icon: 'eye-slash',
  },
  create_agent: { done: 'Made a Wicamarade', doing: 'Making a Wicamarade', icon: 'users' },
  give_conversation_agent: {
    done: 'Gave a question its Wicamarade',
    doing: 'Giving a question its Wicamarade',
    icon: 'users',
  },
  change_agent: {
    done: 'Changed a Wicamarade',
    doing: 'Changing a Wicamarade',
    icon: 'pencil-simple',
  },
  change_conversation: {
    done: 'Changed a conversation',
    doing: 'Changing a conversation',
    icon: 'pencil-simple',
  },
  list_what_to_give: {
    done: 'Looked at what a Wicamarade can be given',
    doing: 'Looking at what a Wicamarade can be given',
    icon: 'plug',
  },
  open_setup_conversation: {
    done: 'Opened the setup with the house crab',
    doing: 'Opening the setup with the house crab',
    icon: 'chat-circle-dots',
  },
  open_new_agent_conversation: {
    done: 'Opened the making of a new Wicamarade',
    doing: 'Opening the making of a new Wicamarade',
    icon: 'chat-circle-dots',
  },
  start_conversation: {
    done: 'Started a conversation',
    doing: 'Starting a conversation',
    icon: 'chat-circle-dots',
  },
  find_conversations: {
    done: 'Searched your conversations',
    doing: 'Searching your conversations',
    icon: 'magnifying-glass',
  },
  search_messages: {
    done: 'Searched your messages',
    doing: 'Searching your messages',
    icon: 'magnifying-glass',
  },
  read_conversation_details: {
    done: 'Looked at a conversation',
    doing: 'Looking at a conversation',
    icon: 'chat-circle-dots',
  },
  read_messages: {
    done: 'Read one of your conversations',
    doing: 'Reading one of your conversations',
    icon: 'chat-circle-dots',
  },
  read_channel_now: {
    done: 'Looked at who is answering in a channel',
    doing: 'Looking at who is answering in a channel',
    icon: 'users',
  },
  read_around: {
    done: 'Looked at what is shared with you',
    doing: 'Looking at what is shared with you',
    icon: 'users',
  },
  list_contacts: {
    done: 'Looked at your contacts',
    doing: 'Looking at your contacts',
    icon: 'users',
  },
  read_person: { done: 'Looked someone up', doing: 'Looking someone up', icon: 'users' },
  read_answer: { done: 'Read an answer', doing: 'Reading an answer', icon: 'chat-circle-dots' },
  read_waiting_call: {
    done: 'Read what a request waiting for you would send',
    doing: 'Reading what a request waiting for you would send',
    icon: 'chat-circle-dots',
  },
  read_lasting_permission: {
    done: 'Looked at what “Always allow” would let through',
    doing: 'Looking at what “Always allow” would let through',
    icon: 'chat-circle-dots',
  },
  send_to_conversation: {
    done: 'Sent a message',
    doing: 'Sending a message',
    icon: 'chat-circle-dots',
  },
  rewrite_conversation: {
    done: 'Rewrote a conversation',
    doing: 'Rewriting a conversation',
    icon: 'note-pencil',
  },
  show_branch: {
    done: 'Showed another version of a conversation',
    doing: 'Showing another version of a conversation',
    icon: 'note-pencil',
  },
  interrupt_conversation: {
    done: 'Interrupted a Wicamarade',
    doing: 'Interrupting a Wicamarade',
    icon: 'stop',
  },
  resume_conversation: {
    done: 'Got a Wicamarade going again',
    doing: 'Getting a Wicamarade going again',
    icon: 'arrow-clockwise',
  },
  answer_question: {
    done: 'Answered a question for you',
    doing: 'Answering a question for you',
    icon: 'question',
  },
  answer_tool_question: {
    done: 'Answered what a service asked you',
    doing: 'Answering what a service asks you',
    icon: 'question',
  },
  trash_conversation: {
    done: 'Put a conversation in the trash',
    doing: 'Putting a conversation in the trash',
    icon: 'trash',
  },
  list_trash: { done: 'Looked in the trash', doing: 'Looking in the trash', icon: 'trash' },
  restore_conversation: {
    done: 'Took a conversation out of the trash',
    doing: 'Taking a conversation out of the trash',
    icon: 'trash',
  },
  erase_conversation: {
    done: 'Erased a conversation for good',
    doing: 'Erasing a conversation for good',
    icon: 'trash',
  },
  list_agent_timers: {
    done: 'Looked at the timers',
    doing: 'Looking at the timers',
    icon: 'calendar-blank',
  },
  set_agent_timer: { done: 'Set a timer', doing: 'Setting a timer', icon: 'calendar-blank' },
  cancel_agent_timer: {
    done: 'Cancelled a timer',
    doing: 'Cancelling a timer',
    icon: 'calendar-blank',
  },
  restore_agent_timer: {
    done: 'Put a timer back',
    doing: 'Putting a timer back',
    icon: 'calendar-blank',
  },
  postpone_agent_timer: {
    done: 'Moved a timer',
    doing: 'Moving a timer',
    icon: 'calendar-blank',
  },
  list_notes: {
    done: 'Looked through notes',
    doing: 'Looking through notes',
    icon: 'notebook',
  },
  search_notes: { done: 'Searched notes', doing: 'Searching notes', icon: 'notebook' },
  read_note: { done: 'Read a note', doing: 'Reading a note', icon: 'notebook' },
  save_note: { done: 'Wrote a note', doing: 'Writing a note', icon: 'notebook' },
  edit_note: { done: 'Changed a note', doing: 'Changing a note', icon: 'notebook' },
  move_note: { done: 'Moved a note', doing: 'Moving a note', icon: 'notebook' },
  list_shelf: { done: 'Looked at the shelf', doing: 'Looking at the shelf', icon: 'scroll' },
  read_from_shelf: {
    done: 'Read something on the shelf',
    doing: 'Reading something on the shelf',
    icon: 'scroll',
  },
  write_on_shelf: {
    done: 'Wrote a text on the shelf',
    doing: 'Writing a text on the shelf',
    icon: 'scroll',
  },
  edit_on_shelf: {
    done: 'Changed a text on the shelf',
    doing: 'Changing a text on the shelf',
    icon: 'scroll',
  },
  list_text_versions: {
    done: 'Looked at the versions of a text',
    doing: 'Looking at the versions of a text',
    icon: 'clock-counter-clockwise',
  },
  bring_back_text: {
    done: 'Brought back an earlier version of a text',
    doing: 'Bringing back an earlier version of a text',
    icon: 'clock-counter-clockwise',
  },
  make_shelf_folder: {
    done: 'Made a folder on the shelf',
    doing: 'Making a folder on the shelf',
    icon: 'scroll',
  },
  move_on_shelf: { done: 'Tidied the shelf', doing: 'Tidying the shelf', icon: 'scroll' },
  rename_on_shelf: {
    done: 'Renamed something on the shelf',
    doing: 'Renaming something on the shelf',
    icon: 'scroll',
  },
  keep_page_on_shelf: {
    done: 'Kept a page on the shelf',
    doing: 'Keeping a page on the shelf',
    icon: 'scroll',
  },
  change_kept_page: {
    done: 'Changed a page on the shelf',
    doing: 'Changing a page on the shelf',
    icon: 'scroll',
  },
  keep_file_on_shelf: {
    done: 'Kept a file on the shelf',
    doing: 'Keeping a file on the shelf',
    icon: 'scroll',
  },
  read_sheet: {
    done: 'Read the sheet on the wall',
    doing: 'Reading the sheet on the wall',
    icon: 'list-checks',
  },
  add_steps: {
    done: 'Added steps to the sheet on the wall',
    doing: 'Adding steps to the sheet on the wall',
    icon: 'list-checks',
  },
  change_step: {
    done: 'Changed a step of the sheet',
    doing: 'Changing a step of the sheet',
    icon: 'list-checks',
  },
  remove_step: {
    done: 'Took a step off the sheet',
    doing: 'Taking a step off the sheet',
    icon: 'list-checks',
  },
  take_down_sheet: {
    done: 'Took the sheet off the wall',
    doing: 'Taking the sheet off the wall',
    icon: 'list-checks',
  },
  put_back_sheet: {
    done: 'Put the sheet back on the wall',
    doing: 'Putting the sheet back on the wall',
    icon: 'list-checks',
  },
  take_off_shelf: {
    done: 'Took something off the shelf',
    doing: 'Taking something off the shelf',
    icon: 'scroll',
  },
  put_back_on_shelf: {
    done: 'Put something back on the shelf',
    doing: 'Putting something back on the shelf',
    icon: 'scroll',
  },
  erase_from_shelf: {
    done: 'Erased something of the shelf for good',
    doing: 'Erasing something of the shelf for good',
    icon: 'trash',
  },
  set_agent_budget: {
    done: 'Set what a Wicamarade may spend',
    doing: 'Setting what a Wicamarade may spend',
    icon: 'coins',
  },
  set_agent_wake_limit: {
    done: 'Set how often a Wicamarade may wake',
    doing: 'Setting how often a Wicamarade may wake',
    icon: 'coins',
  },
  read_notification_settings: {
    done: 'Looked at your notifications',
    doing: 'Looking at your notifications',
    icon: 'bell',
  },
  list_notification_channels: {
    done: 'Looked at your notifications',
    doing: 'Looking at your notifications',
    icon: 'bell',
  },
  set_notification_settings: {
    done: 'Changed your notifications',
    doing: 'Changing your notifications',
    icon: 'bell',
  },
  turn_notification_device: {
    done: 'Changed which devices notify you',
    doing: 'Changing which devices notify you',
    icon: 'bell',
  },
  remove_notification_device: {
    done: 'Removed a device from your notifications',
    doing: 'Removing a device from your notifications',
    icon: 'bell',
  },
  test_notifications: {
    done: 'Sent you a test notification',
    doing: 'Sending you a test notification',
    icon: 'bell',
  },
  list_requests: {
    done: 'Looked at what waits for you',
    doing: 'Looking at what waits for you',
    icon: 'list-checks',
  },
  read_waiting_request: {
    done: 'Read what a request waiting for you would send',
    doing: 'Reading what a request waiting for you would send',
    icon: 'list-checks',
  },
  propose_change: { done: 'Proposed a change', doing: 'Proposing a change', icon: 'lock-simple' },
  list_everyones_models: {
    done: 'Looked at the models everyone can use',
    doing: 'Looking at the models everyone can use',
    icon: 'brain',
  },
  read_instance_settings: {
    done: 'Looked at the settings of this Wica',
    doing: 'Looking at the settings of this Wica',
    icon: 'list',
  },
  set_instance_model: {
    done: 'Set the model of this Wica',
    doing: 'Setting the model of this Wica',
    icon: 'brain',
  },
  remove_instance_model: {
    done: 'Removed the model of this Wica',
    doing: 'Removing the model of this Wica',
    icon: 'brain',
  },
  offer_provider: {
    done: 'Changed which models people may connect',
    doing: 'Changing which models people may connect',
    icon: 'brain',
  },
  set_provider_way: {
    done: 'Changed which subscriptions people may connect',
    doing: 'Changing which subscriptions people may connect',
    icon: 'brain',
  },
  set_linked_billing: {
    done: 'Set how people link their Claude organization',
    doing: 'Setting how people link their Claude organization',
    icon: 'coins',
  },
  remove_linked_billing: {
    done: 'Stopped linking Claude organizations',
    doing: 'Stopping linking Claude organizations',
    icon: 'coins',
  },
  set_connector_client: {
    done: 'Registered this Wica with a service',
    doing: 'Registering this Wica with a service',
    icon: 'plug',
  },
  remove_connector_client: {
    done: 'Removed the registration with a service',
    doing: 'Removing the registration with a service',
    icon: 'plug',
  },
  set_email: {
    done: 'Set how this Wica sends emails',
    doing: 'Setting how this Wica sends emails',
    icon: 'envelope-simple',
  },
  remove_email: {
    done: 'Stopped the emails of this Wica',
    doing: 'Stopping the emails of this Wica',
    icon: 'envelope-simple',
  },
  send_trial_email: {
    done: 'Sent a trial email',
    doing: 'Sending a trial email',
    icon: 'envelope-simple',
  },
  set_history_search: {
    done: 'Turned on the search by meaning',
    doing: 'Turning on the search by meaning',
    icon: 'magnifying-glass',
  },
  remove_history_search: {
    done: 'Turned off the search by meaning',
    doing: 'Turning off the search by meaning',
    icon: 'magnifying-glass',
  },
  set_proxy: {
    done: 'Set the proxy in front of this Wica',
    doing: 'Setting the proxy in front of this Wica',
    icon: 'list',
  },
  try_proxy: {
    done: 'Tried a proxy setting',
    doing: 'Trying a proxy setting',
    icon: 'list',
  },
  remove_proxy: {
    done: 'Stopped using the proxy in front of this Wica',
    doing: 'Stopping the use of the proxy in front of this Wica',
    icon: 'list',
  },
  set_server_limits: {
    done: 'Changed the limits of this Wica',
    doing: 'Changing the limits of this Wica',
    icon: 'list',
  },
  set_files_service: {
    done: 'Chose where the files are kept',
    doing: 'Choosing where the files are kept',
    icon: 'file-text',
  },
  keep_files_here: {
    done: 'Chose to keep the files where this Wica runs',
    doing: 'Choosing to keep the files where this Wica runs',
    icon: 'file-text',
  },
  change_place_without_missing_files: {
    done: 'Chose to change the place of the files without the missing ones',
    doing: 'Choosing to change the place of the files without the missing ones',
    icon: 'file-text',
  },
  give_up_files_service: {
    done: 'Left the S3 service of the files',
    doing: 'Leaving the S3 service of the files',
    icon: 'file-text',
  },
  stop_moving_files: {
    done: 'Stopped moving the files',
    doing: 'Stopping the move of the files',
    icon: 'stop',
  },
  leave_files_service: {
    done: 'Forgot the former place of the files',
    doing: 'Forgetting the former place of the files',
    icon: 'file-text',
  },
  check_instance_setting: {
    done: 'Tried a setting of this Wica',
    doing: 'Trying a setting of this Wica',
    icon: 'list-checks',
  },
}
