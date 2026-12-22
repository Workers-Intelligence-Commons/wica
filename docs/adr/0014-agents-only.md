# 0014. Wica shows agents and loose threads, not conversations

Status: accepted, 2026-12-05. Its section on loose threads is replaced by [ADR 0023](0023-conversations-with-or-without-agent.md). Its section "Wica shows agents, each with one conversation", and its rule that one agent handles one input at a time, are replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md). Its pinned memory is replaced by [ADR 0058](0058-an-agent-keeps-notes-in-files.md).

## Context

[ADR 0007](0007-agents-timers-notifications.md) makes an agent one long conversation with compaction, owned by Wica. A person who works with agents still asks small questions that belong to none of them. An agent that wakes up on its own also spends on its own.

## Decision

### Wica shows agents, each with one conversation

Wica shows a person their agents, not a list of conversations. Each agent has one conversation with the person. The sub-agents an agent starts do not appear among the person's agents. Wica shows them under their parent instead. A sub-agent ends with its task.

### An agent manages its own conversation

Wica gives each agent three tools over its own conversation. The first searches its history, before and after compaction, by words and by meaning. The second compacts the conversation when the agent asks, for example at the end of a task. The compaction keeps what the agent names. The third reads and writes a pinned memory, notes that last through compactions. The pinned memory enters the context only at a compaction, so the prompt cache holds between two compactions.

### Wake-ups enter the journal with their source

Each wake-up of an agent becomes an item of its conversation's journal, and the item names the source of the wake-up. An agent wakes up on a message from the person, on a timer, on an event, on a message from another agent, or at the end of a background call. An event is, for example, a request to a webhook address of the agent or a notification from an MCP server.

The agent or the person sets a timer, which fires once or repeats. A timer missed while Wica was down fires once when Wica comes back, whatever the number of times it missed.

### An agent handles one input at a time

One agent handles one input at a time, and the other inputs wait in a queue. But a message from the person that arrives while the agent works enters at the next model call. The stop button interrupts the agent's work.

### Agents and Wica notify the person through adapters

An agent notifies the person with a `notify` tool and a level of urgency. Wica also notifies the person when an agent waits for an answer or a permission.

Each channel that carries notifications, such as Web Push, email, the desktop application or ntfy, is an adapter. The person's settings decide which notifications pass and when, for example outside quiet hours.

### An agent has its own budget

An agent has its own budget, one level under its person in the hierarchy of caps of [ADR 0005](0005-hierarchical-quotas.md). It also has a limit on its wake-ups per day.

### Loose threads hold small questions outside any agent

A loose thread is a conversation attached to no agent, for small questions. Each one starts empty and has no pinned memory, no timer and no sub-agent. Wica keeps loose threads without listing them in the interface. The person's agents can search them by title and read them. A person can also contribute them to the commons like any conversation. A button turns a loose thread into an agent, whose conversation starts with the thread.

## Consequences

The person's index stream of [ADR 0011](0011-log-based-sync.md) carries the person's agents, not a list of conversations. An agent that schedules itself in a loop stops at its daily limit of wake-ups.
