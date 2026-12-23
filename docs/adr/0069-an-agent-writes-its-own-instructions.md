# 0069. An agent writes its own instructions

Status: enforced, 2026-12-23, by a test that holds that an agent writes its instructions in a conversation of its own at its birth, and starts the next one with them. It replaces the general note of [ADR 0058](0058-an-agent-keeps-notes-in-files.md), the way [ADR 0066](0066-an-agent-can-be-made-with-a-context-which-it-reads-once-at-its-birth.md) runs a birth, and the pinned memory in which [ADR 0035](0035-wica-writes-instructions-and-tools.md) has an agent keep how it works.

## Context

What Wica tells every agent is the same for all of them, so it cannot say what one person wants from one agent. The person shows it by talking, and does not know what instructions are. An agent also takes notes, but a note is about one subject and can become false, while who the agent is holds in every conversation.

## Decision

The person decides what an agent is for and how it behaves, by what they say. The agent writes this down itself, as its own instructions, and changes them when the person shows that they want something else from now on.

These instructions say, in general terms, who the agent is, what it does and how it behaves. They are not notes: a fact about one subject goes in a note about that subject. Every conversation of the agent starts with its instructions, after what Wica tells every agent. The agent opens a note only when it needs it.

An agent made with a context writes its first instructions at its birth. Its birth is a conversation of its own, where the context is the first message, and its next conversation with the person starts with what it wrote.

How to take notes and how to change its instructions are two skills that come with Wica. The agent loads each one only when it needs it, so a plain conversation carries neither.

## Consequences

The person shapes an agent without writing anything for it. An agent can misjudge what the person wants, and the person corrects it by saying so. A birth costs a few calls to the model.
