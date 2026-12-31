# 0058. An agent keeps notes in files, which it searches and edits with a few small tools

Status: enforced, 2026-12-30, by the conformance suite of the store of notes, and by tests of who reads and changes which note, of a write over a version the agent did not read, of a passage to replace, and of a search that would not end. One part is not yet followed: a note keeps what it is linked to, but a conversation does not tell the agent which notes are linked to it. It replaces the pinned memory of [ADR 0014](0014-agents-only.md), the places where [ADR 0035](0035-wica-writes-instructions-and-tools.md) relies on it, and what the default rules of [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) say of an agent's memory. It also limits which notes ADR 0056 lets an agent read. Its general note is replaced by [ADR 0069](0069-an-agent-writes-its-own-instructions.md), where that place holds the instructions of the agent.

## Context

An agent has several conversations ([ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md)), so it needs a place for what must be found from all of them. Its pinned memory is a single text, which the agent replaces whole at each change. The longer that text gets, the more each change costs and the easier it is to lose a part of it.

Agents already work with files on the machines of their person, through tools that read, write and edit them ([ADR 0012](0012-environment-machines.md)).

## Decision

### Notes are Markdown files in folders

An agent keeps its notes in Markdown files, each at a path, for example several files in one folder for a project. To write a note, it chooses a file and writes in it.

Each agent has a root folder for its own notes, which belong to the owner of the agent and which no other agent reads. Each person, each organization and the instance also has a root folder, whose notes are shared, for example between all the agents of a person.

### Reading and writing notes follow the one authorization

The default rules let an agent read and write its own notes. An agent reads the shared notes that its person may read, and changes only those that its person may change ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)). The default rules ask the person before an agent writes in a shared note, because other agents will rely on what it says.

A conversation without an agent has no tool for notes ([ADR 0023](0023-conversations-with-or-without-agent.md)).

The person can read and correct every note of their agents. An agent cannot read the own notes of another one, although its person can, which is an exception to [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md).

### Only a short general note is read without being asked for

Each agent has one general note, with a limit on its length, which every conversation of the agent starts with. The agent opens any other note only when it needs it, because notes can be long and would fill each conversation.

A note can say what it is linked to, for example a conversation. The link is only a hint. In a conversation that a note is linked to, the agent sees that the note exists and its path, and it decides whether to open it.

A note that changes does not change what an open conversation already received ([ADR 0033](0033-cache-kept-unless-the-person-rewrites.md)). The agent gets the new text when it reads the note again, and that of the general note also after a compaction.

### Six small tools work on notes

An agent lists a folder, searches, reads, writes, edits and moves notes. Searching looks for a regular expression in a file or in a whole folder, and gives the matching lines with their place. Reading takes a whole file or some of its lines. Editing replaces an exact passage. It fails when the passage is not there, or when it is there more than once and the agent did not ask to replace every occurrence. Moving also renames a note, or puts it in the trash, where it waits as a conversation does ([ADR 0027](0027-trash-and-account-deletion.md)).

Where the files of a machine have the same tool, both take the same shape, so an agent has one way to work with files.

A write fails when it would replace a version of the note that the agent has not read in the same conversation. A version of a conversation that a rewrite made is a conversation of its own here, as is the place of the agent in a channel: neither holds what the agent read elsewhere. Two agents, or one agent in two conversations, therefore do not erase each other's work.

There is no shell over notes. A person asked to allow a command has to understand it, while a tool call says which note it changes. What notes need most from a shell is to find a passage and replace it, and the tools do both.

## Consequences

An agent can keep many notes without making each reply cost more, because a conversation holds only the general note and those the agent opened there.

The person can give an agent a lasting rule by writing it in its general note.

The pinned memory of each agent becomes its general note.

An agent finds a note again through its path, its links or a search, so it has to give its notes clear paths and links.
