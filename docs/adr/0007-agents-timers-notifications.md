# 0007. Agents, timers and notifications belong to Wica

Status: accepted, 2026-12-05. Its rules on sub-agents and on the one conversation of an agent are replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md).

## Context

A person keeps permanent agents, for example one per project, that wake up on timers, notify the person and delegate to sub-agents. But the harness keeps nothing between two calls and has no notion of time.

## Decision

An agent is one long conversation with compaction, and exists only in Wica. Wica owns the timers, and when one fires, it sends the wake-up to the conversation as an input. A tool that lets an agent schedule its own wake-up comes from Wica. Wica reads the final state of each harness call and decides whether a wake-up, a notification or nothing follows.

Sub-agents use the `lineage` package of the SDK.

## Consequences

Whether a conversation is active or stopped is Wica's state, not the harness's.
