# 0090. The search reads what was said, where it is kept, and opens the message itself

Status: enforced, 2026-12-29. The conformance suite of its storage holds what is found on every database, a test on one server and with each person's agents apart holds that nobody finds what they may not read, and the browser tests hold that a result opens the message.

## Context

The search found rooms. It read, in the browser, the copy of the conversations that the browser had, up to a number of them, and then opened the room at its end, where the person looked for the message by hand.

A conversation is a journal that only grows, except when an edit begins another one ([ADR 0061](0061-a-rewrite-keeps-the-earlier-version-as-a-branch.md)). A database cannot compare words without their accents by itself, and not all of the databases Wica runs on do it the same way. The conversations of a person may be kept apart from those of others ([ADR 0031](0031-cloudflare-adapters-tested-in-miniflare.md)).

## Decision

### The messages are kept a second time, as a search reads them

Wica keeps the words of each message, without the marks of its writing, their case and their accents, beside the conversation they come from. These rows are a copy that can be made again: the journal stays the only record. They are erased with their room.

### The search brings the copy up to date itself

Before it looks, a search reads what each journal holds since it was last read. Nothing that writes in a conversation knows of the search, and a conversation from before it is found like the others. A search that has too much to read says that it is not done, and goes on when it is asked again.

### Only what someone wrote is found

A message of a person, an answer and a message of another agent are found. A thought, a call, what a tool gave back and a note for the model alone are not: they may hold what the person never reads, or what Wica hides.

### It finds what the person reads now

The search looks in the journal that a conversation shows and in the earlier conversations of its thread. It leaves out what an edit replaced, what is in the trash, and the seats of agents in a channel, whose words the channel holds.

### Whoever keeps a conversation decides who finds something in it

A search is made in all the conversations of one person, or in one conversation that they may read. Each search in the conversation of someone else is decided by the same right as reading it, where it is kept, at the moment it is made. An agent finds only what it could read by itself ([ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md)), whoever asks it.

### A result leads to the message

A result opens the room at the very message and marks it, also when it is in work that was folded or in an earlier conversation. The address of the room does not keep it, so that a reload shows the end of the conversation again. The words looked for are in no address.

## Consequences

The first search after the upgrade reads every conversation once, and may take several rounds for a person who has many.

The words of conversations take about twice their room, and once more without their accents.

The search needs Wica: a browser out of reach finds rooms by their names only.

A person whom many others share rooms with asks as many places as there are rooms.
