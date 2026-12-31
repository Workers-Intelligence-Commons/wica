# 0027. Deleted conversations and agents wait 30 days in a trash, and a person can delete their account

Status: accepted, 2026-12-08. Its rule that erasing an agent ends its sub-agents is replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md). What it says of conversations given to the commons is replaced by [ADR 0078](0078-nobody-gives-a-conversation-to-the-commons-from-wica.md).

## Context

People delete conversations and agents by mistake, and want them back. People also have the right to leave Wica with nothing of theirs left behind. The branch main had a trash and the deletion of an account, which the rework lost, and [ADR 0026](0026-interface-structure.md) brings back every feature that no record removes.

An agent does more than talk: it has sub-agents, timers and webhook addresses that wake it up ([ADR 0014](0014-agents-only.md)). Conversations a person gave to the commons are read by the association's jobs, which run apart from Wica ([ADR 0015](0015-official-instance.md)).

## Decision

### Deleting puts a conversation or an agent in the trash

Deleting a conversation or an agent puts it in its person's trash for 30 days. During those days the person can restore it as it was, or erase it at once. After 30 days, Wica erases it.

An agent in the trash does not wake up, so its timers and webhook addresses wait with it. Erasing an agent also ends its sub-agents, its timers and its webhook addresses.

### A person can delete their account right after signing in

A person can delete their account during the 5 minutes that follow a sign-in, so someone who finds an open session cannot do it. Deleting the account erases at once everything the person owns, without going through the trash. What the person's organizations own stays with them, even when the person made it.

### Erasing removes the data from this Wica only

Erasing removes the data from this Wica's database. What the commons already received from a conversation stays there, and its erasure goes through the process of the official instance's texts ([ADR 0015](0015-official-instance.md)), because the association's jobs hold it apart from Wica.

## Consequences

A deleted conversation or agent can come back for 30 days. Wica needs a scheduled job that erases what has been in a trash for 30 days, on every platform. After an account is deleted, an organization keeps working with what it owns.
