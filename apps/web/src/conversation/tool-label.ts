// The name a tool call shows in a conversation (ADR 0025, 0026): Wica's own tools in words, and an
// outside tool as its Connector or machine, then the tool's own name.

/** Wica's own tools, and those of the SDK it runs, by the name the model calls them. */
const OWN: Readonly<Record<string, string>> = {
  search_history: 'Searched the earlier messages',
  compact_conversation: 'Shortened the conversation',
  read_memory: 'Read its memory',
  write_memory: 'Wrote to its memory',
  notify: 'Sent you a notification',
  set_timer: 'Set a timer',
  list_timers: 'Looked at its timers',
  cancel_timer: 'Cancelled a timer',
  search_conversations: 'Searched your conversations',
  search_threads: 'Searched your conversations',
  read_conversation: 'Read one of your conversations',
  read_thread: 'Read one of your conversations',
  ask_user: 'Asked you a question',
  create_child: 'Started a helper agent',
  stop_conversation: 'Stopped a helper agent',
  send_message: 'Sent a message to another agent',
  ask: 'Asked another agent',
  answer: 'Answered another agent',
  machines__list_machines: 'Looked at your machines',
  machines__list_machine_tools: "Looked at a machine's tools",
  machines__call_machine_tool: 'Used a tool on a machine',
}

const SEPARATOR = '__'

/** What a call of the tool `name` shows. */
export function toolLabel(name: string): string {
  const own = OWN[name]
  if (own !== undefined) return own
  const at = name.indexOf(SEPARATOR)
  if (at <= 0) return name
  // A Connector's tool: `<Connector>_<account>__<tool>`.
  return `${name.slice(0, at)} › ${name.slice(at + SEPARATOR.length)}`
}
