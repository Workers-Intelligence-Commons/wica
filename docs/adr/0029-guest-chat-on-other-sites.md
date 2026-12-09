# 0029. Other sites can hold a guest chat, and guests are forgotten after 30 idle days

Status: superseded by [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), which removes the guest chat on other sites and keeps forgetting guests after 30 idle days.

## Context

Guests are part of every server, where a guest has conversations with no agent, uses the instance's model, and has a daily count of messages ([ADR 0016](0016-authentication.md), [ADR 0023](0023-conversations-with-or-without-agent.md)). On the branch main, other sites could also hold a small guest chat of Wica, and Wica erased the conversations of a guest who had not written for 30 days. The rework lost both, and [ADR 0026](0026-interface-structure.md) brings back every feature that no record removes.

Wica runs as a process on Node, and on Cloudflare, where nothing runs between two requests unless a trigger starts it.

## Decision

### Other sites can hold a guest chat

The operator lists in `WICA_EMBED_ORIGINS` the sites that may hold Wica's guest chat. The chat follows the guest rules of [ADR 0016](0016-authentication.md), and Wica treats a request from another site as a guest's, so it drops the request's cookies and authorization, and its answer never allows credentials. An account therefore never answers another site. A site that is not on the list gets no answer it can read.

### Guests are forgotten after 30 idle days

Wica erases a guest's conversations and counts once the guest has sent no message for 30 days. On Cloudflare, a cron trigger runs this erasure. Everywhere else, a timer in the process runs it.

## Consequences

A site can offer Wica's guest chat without giving it access to anyone's account. A guest who comes back after 30 days starts empty.
