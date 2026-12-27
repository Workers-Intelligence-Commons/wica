# 0023. A conversation has an agent or none, and editing a message branches it

Status: accepted, 2026-12-08. It replaces the section "Loose threads hold small questions outside any agent" of [ADR 0014](0014-agents-only.md). Its section "Editing or regenerating a message creates a branch" is replaced by [ADR 0033](0033-cache-kept-unless-the-person-rewrites.md). Its rule that a conversation has one agent or none, and each agent exactly one conversation, is replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md). For the conversation of setup, [ADR 0068](0068-wica-itself-leads-setup-in-a-conversation.md) replaces the rule that the person's agents can search it. Its rule that a person can contribute such a conversation to the commons is replaced by [ADR 0078](0078-nobody-gives-a-conversation-to-the-commons-from-wica.md).

## Context

[ADR 0014](0014-agents-only.md) made the loose thread a kind of its own for conversations attached to no agent. That kind needs its own paths in the API, the authorization and the interface, although such a conversation differs from an agent's conversation only by having no agent. People also want to edit an earlier message or ask for another reply, while the harness of WIC Agent SDK only adds to a conversation's journal at its end.

## Decision

### A conversation without an agent is an ordinary conversation

A conversation has an agent or none. A conversation with no agent goes through the same API, the same rules and the same screens as an agent's conversation, with its agent left empty. Each agent still has exactly one conversation.

A conversation with no agent starts empty and has no pinned memory, no timer and no sub-agent. The person's agents can search such conversations by title and read them, and a person can contribute them to the commons.

### Giving a conversation an agent starts the agent's conversation from it

A button gives a conversation with no agent an agent. Wica creates the agent and its conversation, which opens with the agent's instructions and tools and then holds the journal of the conversation it came from. The agent's model therefore sees its instructions and tools from the first message, as in any conversation of an agent. The conversation with no agent stays as it was.

### Editing or regenerating a message creates a branch

Editing an earlier message creates a new conversation, a branch. The branch copies the journal up to that message, then holds the edited message. Regenerating a reply creates a branch the same way: the branch copies the journal up to the message the reply answers, and the model answers that message again. The original conversation stays as it was, so every journal still only grows at its end. A branch has no agent, even when it comes from an agent's conversation, because each agent has one conversation.

## Consequences

The API and the interface have one path for every conversation. The harness needs no way to cut a journal.
