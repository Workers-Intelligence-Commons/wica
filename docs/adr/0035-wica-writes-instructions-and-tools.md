# 0035. Wica writes the instructions and tools of an agent, and the person shapes it by talking to it

Status: enforced, 2026-12-09, by tests that hold that a person gives an agent a name and no instructions, on the page of a room and through the client, that an agent made before Wica wrote them all keeps the instructions its person wrote, and that an agent whose tools are listed at each call keeps its journals when those tools change. Its rules on sub-agents are replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md), and its use of the pinned memory by [ADR 0058](0058-an-agent-keeps-notes-in-files.md). [ADR 0066](0066-an-agent-can-be-made-with-a-context-which-it-reads-once-at-its-birth.md) adds a context that making an agent can take, which the agent reads once at its birth. [ADR 0069](0069-an-agent-writes-its-own-instructions.md) replaces that use with instructions the agent writes for itself. Its rule of what making an agent asks the person for is replaced by [ADR 0074](0074-a-person-makes-an-agent-by-talking-with-it-before-it-exists.md), in which the agent asks what it is for before it exists.

## Context

The model of an agent, which the interface calls a Wicamarade, reads instructions and a list of tools before the conversation. The instructions are the text often called the system prompt. [ADR 0023](0023-conversations-with-or-without-agent.md) opens the conversation of every agent with them, and [ADR 0033](0033-cache-kept-unless-the-person-rewrites.md) keeps them unchanged until the person rewrites the conversation.

Until this record, the person could write the instructions of an agent. The dialog that makes an agent had a field for them, and the API took them when it created an agent or gave a conversation an agent. Wica then put them after its own instructions. So the person had to know what instructions are and how a model reads them, while the person the interface is built for knows chat apps and nothing about agents ([ADR 0026](0026-interface-structure.md)).

## Decision

### Wica writes the instructions of every agent

Wica writes the instructions that open the conversation of an agent. They hold Wica's own instructions, then the list of the skills the agent may load, which Wica draws from the skills its person may use. Wica's instructions live in its code, so only a new version of Wica changes them, and the change reaches an open conversation only when the person rewrites it, as ADR 0033 decides.

### Wica gives every agent its tools, and the person picks its Connectors

Wica also makes the tools of every agent. They include the tools over its own conversation ([ADR 0014](0014-agents-only.md)), the tools that start and reach its sub-agents ([ADR 0007](0007-agents-timers-notifications.md)), and the tools of its machines and of its skills. The person still picks which of their Connectors an agent uses, as ADR 0033 decides, but the person writes no tool.

### The person shapes an agent by talking to it

Making an agent, or giving a conversation an agent, asks the person only for its name, who it works for and its Connectors. The API refuses a request that holds instructions, so a client written before this record learns that Wica no longer takes them. To change how an agent works, the person tells it so in its conversation, and the agent can keep what must last in its pinned memory (ADR 0014).

### Agents made before this record keep the instructions their person wrote

An agent made before this record keeps the instructions its person wrote, so its conversation goes on as it was. Wica stores them in the `instructions` column of the agent's conversation and puts them after its own instructions in every journal of that conversation, a journal opened by a rewrite included. A sub-agent still receives the instructions of its parent. So the column stays in the Postgres and SQLite storage, and Wica writes an empty text there for every agent made since.

## Consequences

A change to Wica's instructions reaches every agent made after it, with no step from the person. In return, the person can no longer give an agent a lasting rule outside its conversation, so a rule they give lasts only as long as the agent keeps it in its pinned memory or the conversation still holds it.

The storage keeps a column that only agents made before this record use. Removing it waits for a decision on what becomes of their instructions.
