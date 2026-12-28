# 0082. What is shared is a row between a thing and the one it is shared with, at one of three levels

Status: enforced, 2026-12-28, by the conformance suites of the authorization and of each storage, by the tests in which two people share a Wicamarade at each level through the API, with their agents together and apart, by the tests that end what someone shared further each way their own access ends, by the tests that take an access away while a stream is open, a command runs, a message waits or the thing is being shared further, and by the migration test, which opens a Wica of the version before on every database. The rule on tables is held by the dependency rules. It replaces the visibility in the section "Every resource has an owner, a visibility, and one placement rule" of [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), whose placement rule stays for sharing with many, and its rule that nobody but its person reaches a conversation.

## Context

A thing of Wica was private, visible to one organization, or visible to everyone on the instance ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)). It could not be shared with one person, with two organizations, or for reading only, and a Wicamarade or a channel could not be shared at all.

The storage said whose a thing was in a text, such as a word, a colon and an identifier, which the code cut to learn what it named. A database cannot check such a text. A person who was erased could therefore stay named, and a thing could belong to nobody without anything saying so.

On Cloudflare the conversations of each person are in a database of their own, and everything else is in a common one. A foreign key holds inside one database only.

## Decision

### A row says who a thing is shared with, how far, and who shared it

Each kind of thing that can be shared has its own table of accesses: Wicamarades, channels, machines, Connectors, skills, accesses to models, and folders of a shelf. A row names the thing, a person or an organization, the level, who gave it, whether they gave it for the owner or from an access of theirs, and when. A row that names neither a person nor an organization shares the thing with everyone on the instance. An access has no end date.

### There are three levels, and each one gives what the one before gives

- **See** is to read a room, or to know that a thing is there and what it is.
- **Use** is also to talk in the room, or to use the thing.
- **Manage** is also to settle everything about it, with who it is shared with.

Erasing for good what the storage cannot bring back stays with the owner of a room, at every level. A viewer of an organization only sees what is shared with it.

### A Wicamarade is shared whole

Whoever a Wicamarade is shared with reads its old conversations and what it knows, and whoever may use it reaches its tools through it. There is no choice service by service.

Whoever manages it for its owner gives it only what they may use themself, so that nobody reaches through a shared Wicamarade a thing that is not shared with them.

### What someone else asks is theirs, and a person agrees to it

What a person writes to a Wicamarade someone shares with them stands under their own name. Only a person who manages the Wicamarade agrees to a call that waits, never a Wicamarade. What is the owner's alone, such as a permission, a secret or what is erased for good, waits for the owner.

### Sharing with many follows the rule of placement

Sharing with an organization takes one of its admins or owners, and sharing with everyone takes an administrator of the instance, for a room as for any other thing. Sharing with one person takes only the right to manage the thing.

### An access taken away stops at once

The next question finds the access gone. What was already under way asks again when the access changes: a stream that is open closes, a call that runs on a machine or in a Connector is stopped, and a message that waits its turn is never answered. Each of them also asks again by itself after a moment, because the notice of a change may be lost.

Nothing made from an access works once that access is taken away. What someone had shared from it ends with it, and so does what the next ones had shared in turn. The same holds when their level no longer lets them share, when they leave the organization the thing is shared with, are removed from it or only see what is there, for good or for a while, and when the thing is private again. Coming back gives them their access, and gives nobody what they had shared from it. Someone whose place in the organization ends by itself shares nothing further, because nothing happens at that end which could take it back. Someone who shares a thing at the very moment they lose it shares nothing: the change is written, then the right to make it is asked again. What an administrator shared for an organization or for the instance stays when they leave, because they shared it for the owner. Only the owner of a Wicamarade makes the address that wakes it, because whoever read that address keeps it.

### The storage names only what exists

The owner of a thing is in a column for a person and a column for an organization, and both reference their tables. A column that holds an identifier references the row it names, on every database, and the keys are checked there. The code never cuts an identifier to learn what it names.

Where two databases hold a thing and what names it, both have the row that is named. The common database therefore holds one row for each room, which says whose it is, and that row is what an access names.

A few columns cannot have such a key, for example the name of a stream or a text that quotes a call. Each one is in a list the tests read, with its reason.

### Where people's agents live apart, a request goes to where the room lives

A request that names a room someone else owns goes to where that person's agents live, which asks the authorization like any other request. The way in reads only the address.

## Consequences

Taking a thing back from someone who managed it also takes it back from those they had shared it with. The owner shares it again with those who should keep it.

A new kind of thing that can be shared needs its table of accesses, and gets the levels, the lists and the withdrawal from what the others use.

A Wicamarade shared for use can do for someone else what its owner let it do without asking. The owner sees this when they share it, and the person they share it with never sees more of it than the conversation shows.

On Cloudflare, someone's own Wicamarade cannot read a room that someone else shares with that person, because each one works where its person's conversations are. The person reads it themself. A change that concerns everyone on the instance reaches what is under way there only when it asks again by itself.

A change of version drops the few rows that named someone or something already gone.
