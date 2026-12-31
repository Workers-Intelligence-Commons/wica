# 0034. Two agents of the same owner never share a name

Status: enforced, 2026-12-09, by tests that hold that a name another agent of the same person already has is refused, at creation and when a conversation is given an agent, that sub-agents are left out of that count, that the trash frees a name, and that the client hands the refusal back with the name it refused. Its exception for sub-agents is replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md).

## Context

A person tells their agents apart by their names in the list of conversations. But Wica let two agents of one person share a name, so a person ended up with two agents named "a" that the list showed the same way.

## Decision

Wica refuses to create or rename an agent with a name that another agent of the same owner already has. The owner is a person, an organization or the instance, as in [ADR 0004](0004-ownership-and-visibility.md). Two names are the same when they match without regard to letter case or to the spaces around them.

An agent in the trash frees its name. When restoring it would give an owner two agents with one name, Wica asks the person for another name first.

Sub-agents are left out of this rule, because their parent names them for one task and can start several for the same kind of task.

## Consequences

The name of an agent identifies it among its owner's agents in the interface. In return, creating, renaming and restoring an agent can now fail with a name already taken, which the interface explains with the name in question.
