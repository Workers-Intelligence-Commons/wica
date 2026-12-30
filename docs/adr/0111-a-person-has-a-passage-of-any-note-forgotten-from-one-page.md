# 0111. A person reads what all their agents noted on one page, and has a passage forgotten there at once

Status: enforced in part, 2026-12-30, by tests on random notes, that forgetting takes only the lines of the passage and that putting back gives the exact text, and by tests that a change made from another version of the note does nothing and that an agent gathers only its own notes and the shared ones. A browser check holds that the page says when a note changed and nothing was erased.

## Context

Each agent keeps notes of its own, and all the agents of a person share others ([ADR 0058](0058-an-agent-keeps-notes-in-files.md)). The person may read and correct every one of them, but only in the room of each agent, so someone with many agents cannot see what is known of them. To have a thing forgotten, they ask an agent and wait for a model to change its note.

## Decision

### One page gathers the notes the person may change

It shows the notes of each agent the person has under the name of that agent, then those all their agents share. An agent someone else shared with the person is not there, nor are the notes of an organization or of the instance. A note the person may read and not change stays in the room of its agent. The page stores nothing of its own.

### What is forgotten is a passage, read from how the note is written

A passage is a title, an item of a list with what is under it, a paragraph, or a row of a table. A paragraph whose lines each say something of their own is one passage for each line, and lines that may be one sentence stay together. A piece of code, a quotation, and what a note says of itself before its text are each one passage. Only whole lines leave the note, and the passages around them stay as they were read.

### Forgetting and correcting change the note at once and call no model

Both are the one service that edits a note, which can name the place of a passage and the version of the note that was read. Nobody is asked to confirm, because the page keeps what was forgotten where it was, with a button that puts it back, until the person leaves.

### A note that changed is read again, and nothing else is erased

A change that names another version than that of the note does nothing. The page says so and shows the note as it is now. What was forgotten before can still come back where the passages around its place still touch, in a single place of the note. Otherwise the page says that it cannot, and shows its words.

### The page says what forgetting does not reach

An agent can search the past conversations of its person, and an open conversation keeps what it already received ([ADR 0033](0033-cache-kept-unless-the-person-rewrites.md)). The page says both, because a person who has something forgotten would otherwise believe that it is nowhere.

### An agent gathers only what it may read

The same service gives an agent its own notes and the shared ones, because no agent reads the notes of another. This is one more tool than ADR 0058 lists.

## Consequences

The person sees everything their agents noted without opening each room, and has a mistake corrected without a conversation.

What was forgotten cannot come back once the person left the page, since nothing keeps it.

A guest has no such page, because they have no shared notes and few settings.
