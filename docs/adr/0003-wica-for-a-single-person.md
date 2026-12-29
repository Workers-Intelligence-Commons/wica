# 0003. Wica can run for a single person

Status: accepted, 2026-12-05. [ADR 0088](0088-each-spending-is-a-row-and-a-limit-holds-for-one-key.md) replaces that this mode counts nothing: what is spent is kept there too, and no limit applies.

## Context

Organizations, sign-in and quotas would only get in the way of a server that the command line hosts locally, because such a server serves one person.

## Decision

Wica has a single-person mode, in which it has one account and no sign-in, no organization and no quota. Guests remain, as on every server ([ADR 0016](0016-authentication.md)). In that mode, every resource belongs to the one person.

## Consequences

Sign-in, organizations and quotas sit on top of the rest of Wica and can be absent. So code below them does not assume that sign-in happened.
