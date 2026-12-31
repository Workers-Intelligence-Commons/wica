# 0061. A rewrite keeps the earlier version as a branch the person can switch to

Status: enforced, 2026-12-30, by tests that an edit and a reply made again each keep the earlier version, that the agent goes on from the branch the person shows, and that editing a message of an earlier conversation begins a new one, and by browser tests of the control that switches between versions. It replaces, in the section "The person's actions rewrite the conversation in place" of [ADR 0033](0033-cache-kept-unless-the-person-rewrites.md), the words "so there are no branches and no versions" and the sentence "The earlier journal stays stored with the conversation, while the interface shows only the new one." It adds to [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md) what an edit does in an earlier conversation of a thread.

## Context

When the person edits an earlier message or regenerates a reply, Wica rewrites the conversation in place ([ADR 0033](0033-cache-kept-unless-the-person-rewrites.md)). The earlier version then disappears from the interface. A person who regenerated a reply cannot go back to the one they had, and a person who edited a message cannot compare the two answers. Chat apps solve this with branches: each version of a message stays, and a small control switches between them.

The branches of [ADR 0023](0023-conversations-with-or-without-agent.md) failed because each one was a new conversation without the agent. Branches inside one conversation keep the agent.

A thread holds several conversations, and only the last one is open ([ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md)).

## Decision

### Editing a message or regenerating a reply makes a branch of the same conversation

The conversation keeps its identifier, its agent and its title. Its earlier version stays as a branch, with everything that followed the rewritten point, and the new version becomes the branch the person sees. Each branch keeps its own journal of the harness, so the agent continues the branch the person sees when they write.

### A small control switches between branches

Where a message has several versions, a control near it shows its position and their count, for example 2 / 3, with a button to go to the previous version and one to go to the next. The control shows on hover and on keyboard focus, and stays visible on a touch screen. Switching changes the message and everything under it to that branch.

### Editing a message of an earlier conversation begins a new conversation

An earlier conversation of a thread stays as it was. When the person edits one of its messages, Wica begins a new conversation at the end of the thread, which holds that conversation up to the edited message, then the edited message.

## Consequences

A rewrite still breaks the cache once, and switching to another branch then writing breaks it again for that branch.

A rewrite still cannot undo what tools already did. The note that lists them goes into the new branch as before.

Stored conversations grow with every branch the person keeps.
