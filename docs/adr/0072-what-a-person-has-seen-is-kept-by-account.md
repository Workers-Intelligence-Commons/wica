# 0072. What a person has seen is kept by account, and only grows

Status: enforced, 2026-12-26. The conformance suite of its storage holds that a mark only grows, for one person alone, on every platform, and the browser tests hold that a second device follows and that another account of the same organization does not.

## Context

Each browser counted by itself the replies its person had read. What a person read on their phone was therefore new again on their computer, both in the count beside a room and among the stories of Home.

A person's devices may write at the same moment, and one of them may come back after days without a network with what it knew then.

## Decision

### A person's account keeps what they have seen

Wica keeps, for each person and each journal of a conversation, which items they have seen. Every place that counts what is unread reads from it: the stories, the rooms and Home. No browser keeps a count of its own, only what it has not managed to save yet.

### It is for that person alone

What one person sees changes nothing for anyone else, whatever organization or channel they share. No agent and no program marks anything as seen in the person's place.

### A mark only grows

What was seen stays seen. Two marks of the same journal, from any two devices and in any order, add up to everything that either of them says was seen. A mark names places in a journal, so a rewrite of the conversation, which begins another journal ([ADR 0033](0033-cache-kept-unless-the-person-rewrites.md)), begins another mark.

### The person's other devices follow it as they follow the rest

What a person has seen travels in the stream of their index, written in the same transaction as the data ([ADR 0011](0011-log-based-sync.md)).

### Marking as seen never holds the interface back

The interface counts something as seen at once. It saves the mark afterwards, and tries again quietly when that fails, also after the page was closed.

### Seen is not answered

A request that waits for the person stays until it is answered, seen or not.

## Consequences

A story read anywhere is read everywhere.

A conversation that no device of the account counted yet starts as read, so that a first visit does not present a whole history as new. A reply that came before that visit is then not shown as new either.

Nothing can be marked as unread again without a new record, since a mark only grows.
