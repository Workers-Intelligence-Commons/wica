# 0087. A link gives the same access as a name, ends for everyone at once, and is the only way to be a guest

Status: enforced, 2026-12-28, by the conformance suites of the links and of the accesses on each storage, by the tests in which a stranger opens a link, talks, makes an account and keeps everything, in which a link is closed while guests read, and in which one of them is taken out, and by the test that goes through every action a guest may take and fails when a new one is not classed as making a model answer or not. It replaces, in [ADR 0083](0083-a-guest-is-a-person-whose-proof-is-a-key.md), what lets someone become a guest and what is shared with a guest. [ADR 0089](0089-a-bank-lends-credit-on-a-key-never-the-key.md) replaces, for whoever came by the link of a bank, that a link opens only a room and that a guest has nothing of their own.

## Context

A person could try Wica as a guest, alone in front of a quick question, before they made an account. Nobody had invited them, so Wica had to guess who they were in order to limit them, from traces their browser leaves, and had to ask for their consent to do so.

What people want is to show a friend a Wicamarade that exists. A friend without an account could not see anything.

## Decision

### A link is a door to one room, at one level

Whoever may share a Wicamarade or a channel makes a link to it, to read it or to use it. A link never lets anyone manage. It gives what sharing with a name gives, old conversations included, and the person is told so before the link is made.

A link has no end date. It lasts as long as whoever made it may share the room: once they may not, it is deleted, and giving them that right again does not open it again. Its address holds a random secret, of which Wica keeps what it needs to show the link again to those who may close it.

### Opening a link gives an access that names the link

Someone who has an account gets an access of their own to the room. Someone who has none becomes a guest, is in the conversation at once and fills in no form. In both cases the access names the link it came by.

A link opens nothing for someone whom the owner of the room blocked, and nothing for anyone while the account of its owner or of whoever made it is deactivated. The answer is then the one of a closed link, and no access is written.

Whoever opens a room by a link is told that everyone in the conversation, and anyone with the link, can read what they write.

### Closing a link ends every access that came by it

Closing a link ends, in one act, the access of everyone who came by it. Someone who was given the same room in another way since keeps what they were given. A closed link opens nothing, and says only that it is closed.

### Someone who came by a link can be taken out of the room

Whoever may share the room sees who came by a link, and takes one of them out without closing it for the others. That person comes back by none of the links open at that moment, whatever way they had come, also once they have an account. Wica knows a stranger only by the key their browser holds, so with another browser they could come back. The one who takes them out is told that closing the link is the only sure way. Someone who leaves by themself may come back.

### Nobody is a guest except by a link

There is no other way to be a guest. A guest has no conversation of their own, no Wicamarade, no contact and no username. Everything they do that makes a model answer counts within the daily limits the instance sets for guests: a message, a new try, a request they answer, and what they had asked for later, which waits for the next day once the limit is reached. One place counts it all, because an action left out would let a guest spend without limit. A call that left for a model counts even when it fails. An action refused before any call, or that leaves a model nothing to answer, takes nothing. Besides, the number of guests that one place and one link can make in a period is limited.

A guest from before this record keeps reading what they had.

### A guest who makes an account stays the same person

Making an account changes only their way in, so what they wrote and what they can open stay. A guest who enters an account they already had brings it what they could open.

## Consequences

Whoever holds the address of a link can open it, so a person who wants to choose who comes shares with a name.

The one who shares pays for what guests ask. The daily limit of the instance bounds it.

Someone who came by a link that is closed loses the room, with what they wrote there, unless it was shared with them otherwise since.
