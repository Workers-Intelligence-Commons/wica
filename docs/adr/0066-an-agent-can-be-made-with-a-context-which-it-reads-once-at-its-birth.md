# 0066. An agent can be made with a context, which it reads once at its birth

Status: followed, 2026-12-22. It adds to [ADR 0035](0035-wica-writes-instructions-and-tools.md) what making an agent asks for. The way a birth runs is replaced by [ADR 0069](0069-an-agent-writes-its-own-instructions.md).

## Context

During setup, the house crab learns how the person lives, so that it can make the Wicamarades the person needs. Each of those Wicamarades must start knowing what concerns it, and only that: the Wicamarade that handles a developer's paperwork has no use for their projects. An agent writes its notes alone ([ADR 0058](0058-an-agent-keeps-notes-in-files.md)), and whatever an agent can do, a person can also do in the interface ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)).

## Decision

Making an agent can take one context: a free text that says what the agent is for and what it should know. A person writes it in the dialog that makes an agent, and an agent gives it when it makes another one.

When an agent is made with a context, it runs once at its birth. Wica tells it that it has just been made and gives it the context, and the agent writes in its own notes what it needs to keep. An agent made without a context runs nothing until it is spoken to.

## Consequences

A Wicamarade starts its first conversation knowing what concerns it, without the person saying it again. Its birth costs one call to its model. What the person later tells one Wicamarade does not reach the others, because each keeps its own notes.
