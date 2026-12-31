# 0086. In a channel, an agent starts work only when a message calls it with an at sign

Status: enforced, 2026-12-28, by the tests of whom a message calls, and by a test that counts the calls to the model for a message without an at sign and for a name inside a quote. It replaces the host of a channel, and the rule that a name alone calls an agent, in the section "A channel gathers the person and several agents" of [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md).

## Context

In a channel, a message that named nobody was answered by one of its agents, the host. A name anywhere in a message woke the agent that bore it. A channel can now hold several people ([ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md)), who also talk to each other. With a host, each word between two people started a model and cost money. With a bare name, speaking about an agent woke it.

## Decision

### An at sign before a name calls an agent, and nothing else does

A message in a channel wakes each agent whose name it writes after an at sign, whoever writes it and however many people are there. A message without one is read by the agents at their next turn and starts nothing. A channel has no host.

When two agents of a channel have the same name, the username of the owner before the name tells them apart. The name alone then calls the agent of the one who writes, or else the one that joined first.

### A name inside a quote calls nobody

A reply quotes the message it answers. An at sign in a quoted line wakes nobody, because it repeats a call already made.

### Two cases call without an at sign

When exactly one agent of a person waits in the channel for their answer, a sentence of theirs that calls nobody answers it. What anyone else writes answers nothing in their place and wakes nobody. In the conversation two agents have with each other, what one says is for the other. A person who writes there calls with an at sign, as in a channel.

### Whoever may use an agent has it for their own agents too

An agent of a person may call any agent of the channel that this person may use. The owners of both read the exchange, and each one pays for their own agent. A call that needs an approval is approved by a person. An exchange between agents stops at its limit, as before.

## Consequences

People can talk in a channel at no cost.

Someone who forgets the at sign gets no answer. The interface therefore puts the names within one press of the message field.

An agent that wants an answer from another one must write its name with the at sign, so its instructions say so.
