# 0073. Each room has a shelf, where what is worth keeping stays and is changed by both

Status: enforced, 2026-12-26, by the conformance suite of the shelf, which runs each adapter on the runtime Wica runs it on, by the tests of what may be done on a shelf and by whom, by random writing of several authors that holds that no sentence is lost, run into another or hidden from who has the text open, and by the browser checks, in which a person and a Wicamarade write in one text at once. No check holds what a real model does with the shelf.

## Context

What a Wicamarade writes for someone, such as a letter or a list, lies in the conversation. It goes up with each message, it cannot be corrected in place, and a small change means writing it all again. A page it shows ([ADR 0059](0059-one-closed-frame-shows-every-page-wica-did-not-write.md)) goes up the same way. The notes of a Wicamarade stay, but they are for itself.

Files have a store ([ADR 0072](0072-files-live-in-a-store-of-their-own.md)), and texts in Markdown stay in the database, where they are searched and edited.

A person and a Wicamarade who change one text at the same time bring the risk that one erases what the other has just written, without either knowing.

## Decision

### Each room has one shelf, for texts, pages, files and folders together

A room is a Wicamarade's or a channel's, and its shelf belongs to it whatever conversation of it is on screen. A thing has an identity that stays when it is renamed, moved or changed, so that other parts of Wica can point at it. A folder holds things and no other folder.

A file that reaches the shelf from a call is copied, and a page is kept with its data, so that a thing on the shelf outlives the conversation it comes from.

### The shelf is for both, and the notes are for the Wicamarade

What both read and change is on the shelf. What a Wicamarade writes to remember is in its notes. They are two places with two names, for the person and in the tools, and neither shows what the other holds.

### Nobody's words are lost when two write at once

Whoever changes a text says which version they started from. When the text has moved since, Wica puts the two changes together. When both changed the same words, both stay, one after the other: a person can remove a sentence too many, and cannot find again one they never saw go.

The paragraph is what the merge and the page both count in. Two paragraphs written apart never run into one, only the paragraph both changed is there twice, and each version is a paragraph of its own. A line does not do: a text has empty lines everywhere, which say nothing of where they stand.

A browser keeps what is typed until Wica has answered that it holds it, across a cut network and a closed page. Each window keeps its own, and another one sends it only once that window is gone. Sending the same change again changes nothing, however much was written since.

A text erased while someone writes in it stays on their screen until they leave it, and can be kept as a new one.

A Wicamarade changes a passage by naming it as it is. When the passage is not there, or is there several times, nothing changes and it is told to read again.

### What the other changed is shown, and an earlier version can be brought back

The person sees that a text was changed, by whom and where, until they say they saw it. Each version keeps who wrote it and when. Versions one author writes in a row, close in time, count as one. Bringing one back makes a new version, so it can be undone too.

### The person writes in the text as they read it, one piece at a time

A text is shown set, and the piece being written shows its Markdown. What another changes moves neither the cursor nor the piece under the person's pointer, because someone who takes time between aiming and pressing would press something else. The piece being written covers whole paragraphs, or an empty place between two, so that what another adds to it shows in it, and the person never erases words they have not seen. The person undoes what they did, whatever others wrote since: the place that changes comes into view and is marked, and a change that others wrote over is said to be past undoing, before anything older is undone. Whenever two versions of the same words stand in the text, the person is told so, whatever brought them there. This needs no editor from elsewhere: the text stays the plain Markdown the Wicamarade reads.

### Wica says which thing is open

What the person has open beside the conversation is told to the Wicamarade when it looks at the shelf, so that "shorten the second paragraph" needs no name. The Wicamarade reads the shelf when it needs to, and nothing of it is added to each message.

### A comment on a passage is part of the message that makes it

A person speaks of a passage by pointing at it: one press on a paragraph puts it in the message they are writing, or only the words they chose in it. The press changes nothing in the text. What is done with the passage is up to what the person writes about it.

The message holds the passage in its own words: the name of the text, the exact words, the paragraph they are in, and the place and version they were at, each followed by its comment. A message has no other part for it, so that the journal, another device, a copy of the conversation and the Wicamarade all hold the same thing. A person never sees how this is written: they see a piece of paper with the name of the text and its first words.

The message quotes the words commented on and nothing around them, because someone may read a conversation without being allowed to read what is on the shelf.

When the text says the same words at several places, the place tells the one that was commented on, followed from version to version. A change there is made at that place or refused, never made at another by a guess. The same following leads a person from the message to what the passage became; when it is gone, or the text is, Wica says so and shows the words as they were.

### The conversation says who may see and change what is on its shelf

Seeing a thing asks the authorization ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)) whether one may see the conversation, and changing it whether one may write there. In a channel, every member that may write there may change the shelf, its Wicamarades included. Everything the person can do there has its tool ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)), except to erase at once, which always asks the person.

A kept page runs in the same closed frame as in the conversation, and what it asks for passes the same questions.

### What leaves the shelf can come back for a time, then goes with its files

A thing taken off waits as long as what is in the trash, and is put back where it was. Then, or when the person erases it, it goes with its versions and its files, the files first. Erasing a room or an account erases its shelf, and the export of an account holds it.

## Consequences

A letter or a list has one place, and the conversation can speak of it instead of repeating it.

Two people who rewrite the same sentence at once find both sentences, and one of them has to choose.

A text shows its marks where it is written, such as the stars around a bold word. Someone who has never seen Markdown sees them there, and buttons put them for the most common ones.

What a person ticks inside a page is kept only when the page sends it, as in the conversation.
