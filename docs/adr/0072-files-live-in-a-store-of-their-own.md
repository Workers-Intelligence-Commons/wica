# 0072. Files live in a store of their own, which every Wica has

Status: enforced, 2026-12-26, by the conformance suites of the store and of its records, which run each adapter on the runtime Wica runs it on, and by the tests of what a call returns, which follow a file to the model, the browser, the export and the erasure, and hold that an upload or a removal that stops half-way ends with nothing left. No check holds a real service: the adapter for S3 is tested against a server on the computer that runs the tests, and the one for R2 in the local runtime of Cloudflare. [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces the sentence where Wica does not start without a store: it always has one where it runs.

## Context

A tool can return an image, a PDF or an archive. Wica kept it whole in the conversation, written as text in the database. The database grew with every file, each reading of the conversation carried all of them, and a file larger than a row allows could not be kept at all.

Documents, attached photos and voice will bring larger files. A database holds them badly, and each platform Wica runs on has a store made for them: a bucket, or a folder of the computer.

A store apart from the database brings a problem the database did not have. No transaction covers both, so a stop between the two could leave a file nobody knows of, or a name with nothing behind it.

## Decision

### Every Wica has a store of files

Files live in a store of objects, reached through a port with adapters as the database is ([ADR 0010](0010-modules-ports-adapters.md)). There is one adapter for the services that speak S3, one for the binding of Cloudflare R2, and one for a folder of the computer. Wica does not start without a store, and says what is missing. A local Wica uses a folder beside its database, with nothing to set.

Texts in Markdown, such as notes and skills, stay in the database, where they are searched and edited.

### The database says what each file is, and the store holds its bytes alone

A record names the file, its conversation, its person, its type and its size. The key of the bytes is drawn at random and says nothing. The store is private to Wica: no address of the store is ever given to anyone.

### Who may reach a file is who may reach its conversation

A file goes with one conversation. Reading it asks the authorization ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)) whether the person may see that conversation, and adding or removing one asks whether they may manage it, at each request. A file nobody may see looks unknown.

A browser receives a file as a download that can run nothing, whatever its type. A file that a call returned leaves Wica without the secrets Wica knows ([ADR 0060](0060-a-conversation-shows-what-happened-in-the-order-it-happened.md)), which are hidden as its bytes pass, and the store keeps it as the call returned it.

### A file is never held whole to be received, sent or exported

Its bytes pass as they come, up to a size that the instance sets. The exception is the model: a file that a call returned is given to it whole, as its protocol asks. One call gives it a limited size of files, the latest first, and says in words which ones it leaves out.

### The record comes first and goes last

A record is written before the bytes arrive and removed after they are gone, so whatever stops half-way leaves a record that says so. A file that is not whole, or that is leaving, is shown to nobody. Wica finishes later what stopped, once the bytes can no longer be arriving.

A file that a call returned waits until a conversation is seen to name it, and is removed when none does. Erasing a conversation, an agent or an account erases its files first, and an erasure whose files could not be removed says so and can be asked again.

### The conversation names the file a call returned

The journal holds the name of the file in place of its bytes, and the model receives the bytes at each call as before. When the store does not answer, the file stays in the conversation, because running the call again could act twice. Conversations written before this record keep their files inside them and stay readable.

A conversation given to an agent gives it copies, so that each of the two can be erased alone.

### The export holds the files

The export of an account is one archive, with the files and a description of the account. An export whose files cannot be read breaks off instead of leaving them out in silence.

## Consequences

The database holds words again, and a file costs what its store costs.

Whoever runs a Wica on a server has a store to provide before they update, and has two things to back up together.

Each call to the model reads the files of the conversation from the store, which adds a moment to it. While the store is down, a conversation that names a file cannot go on.

A removal is not always at once: a file whose arrival was cut stays in the store, unreachable, for about a day.
