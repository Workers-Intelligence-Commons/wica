# 0007. Agents, timers and notifications belong to the hub

Status: accepted, 2026-12-05

## Context

A person keeps permanent agents, for example one per project, that wake up on timers, notify the person and delegate to sub-agents. But the harness keeps nothing between two calls and has no notion of time.

## Decision

An agent is one long conversation with compaction, and exists only in the hub. The hub owns the timers, and when one fires, it sends the wake-up to the conversation as an input. A tool that lets an agent schedule its own wake-up comes from the hub. The hub reads the final state of each harness call and decides whether a wake-up, a notification or nothing follows.

Sub-agents use the `lineage` package of the SDK.

## Consequences

Whether a conversation is active or stopped is the hub's state, not the harness's.
