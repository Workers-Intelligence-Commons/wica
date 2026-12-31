# 0005. Usage quotas are hierarchical caps

Status: accepted, 2026-12-05. [ADR 0088](0088-each-spending-is-a-row-and-a-limit-holds-for-one-key.md) replaces what counts at a level, which is what the key of that level pays, and when it is counted, which is before the call.

## Context

An organization's usage must be shared among its members, for example a member limited to 25% of their organization's usage.

On the branch main, a module of the server prices requests and defines allowances, but nothing calls it yet.

## Decision

Quotas form a tree whose levels are instance, then organization, then member, with room for more levels. Each level has a cap, as an absolute amount or as a share of its parent. Shares are caps, not reservations, so the shares of members may add up to more than their parent. Every usage counts at every level above it. A model call passes only if every level has room.

Wica enforces quotas by wrapping the model adapter it gives the harness. Before a call, the wrapper checks every level. After the call, the wrapper records at every level the usage that the adapter reports. So the harness sees a model that sometimes fails with a quota failure.

## Consequences

The harness knows nothing about quotas.

A level whose members have spent their caps can stay below its own cap.
