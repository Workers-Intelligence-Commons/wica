# 0004. Every resource has an owner and a visibility

Status: accepted, 2026-12-05

## Context

Models, Connectors ([ADR 0017](0017-protocols-at-the-edge.md)), machines and agents need an owner and a visibility, because some are personal, some belong to an organization and some to the whole instance. Skills already have them, with a visibility that is private, organization or instance.

## Decision

Every resource the hub holds has an owner, which is a person, an organization or the instance, and a visibility on the same levels. The hub applies these rights in two places. When the hub assembles a conversation, it gives the conversation only the tools, skills, machines and models that its person may use, so the model never sees the others. When a tool is called, these rights feed the harness's permissions port, for example to deny a call on a machine that belongs to someone else.

## Consequences

The tool list a conversation receives depends on its person's rights. That list stays the same for the life of the conversation, so the prompt cache stays valid.
