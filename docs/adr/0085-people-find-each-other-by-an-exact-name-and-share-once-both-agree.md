# 0085. People find each other by an exact username, and share at once only when both agreed to know each other

Status: enforced, 2026-12-28, by the conformance suite of the contacts on each storage, by the tests in which two people ask, accept, refuse, block and share through the API, together and apart, by the tests that follow each door a blocked person could come back by, on every storage and across apart places, and by the test that gives a username to everyone who came before.

## Context

A thing can be shared with one person ([ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md)), but nothing in Wica let a person say whom. The only name a person had was their email address or an identifier. An address is private, and an identifier cannot be told to a friend.

A name that anyone can type is also a door for strangers. Someone can try names to learn who is on an instance, take a name that looks like another, or send requests by the hundred.

## Decision

### Everyone with an account has a username, unique on the instance

Wica proposes one from the name of the person, and gives it at once, so that nobody has to choose before they can be found. The person changes it when they want. Someone who had an account before usernames gets one in the same way, and two people with the same name each get their own. A guest has none.

Two usernames that look alike count as the same one. A few names that would pass for Wica or its administrators are kept from everyone.

A username the person had before stays theirs and still leads to them, even when it looks like the one they have now, so nobody can take it to receive what was meant for them. A person changes theirs a limited number of times in a period. A name tried as one's own says whether someone has it, so it counts among the names a person looks for, before any answer.

The Wicamarade of someone is named by their username, then its own name.

### There is no directory, and an address is never shown

A person is found by typing their exact username. Wica offers no list, no search and no completion of the people of an instance. No page, list or answer shows the email address of someone else.

A name that nobody has and a name whose person blocked the one who asks get the same answer. Tries that find nobody are counted, and past a limit the person waits.

### Sharing at once takes a contact, an organization or an access already given

A person shares at once with a contact, with someone of an organization they are both in, and with someone who already has the thing. With anyone else, sharing a Wicamarade or a channel sends a request to be a contact, which says what is offered. Accepting it makes the two contacts and opens what was offered, if the one who offered may still share it then.

The requests a person may send are counted, and one that was refused cannot be sent again for a while, even when the one who asked withdrew it.

### Blocking takes everything back, and says nothing

Blocking someone ends the contact, keeps what they send away, and ends every access each of the two has to what the other owns, whoever gave it. The links one made to what the other owns are deleted, and what one gave others of it ends too. Otherwise the person who is blocked would come back by a door of their own or by someone else's. Neither can share with the other any more, by name, by a link or through someone else. Nobody else can share with one of them what belongs to the other, whose links open nothing for them and leave no access behind. Whoever tries is told to ask the owner, not that there is a block. The Wicamarades of one no longer read or wake those of the other.

While the block lasts, neither opens a room of the other, even one shared with a whole organization or with everyone. The Wicamarades of each therefore leave the channels of the other and cannot be put back there, because one that stayed would read for its person. What one asked a Wicamarade of the other to do later ends.

The one who is blocked is not told. In a channel where both remain, each stays, and the interface hides from the one who blocked what the other writes.

Unblocking gives nothing of this back: what was shared is to share again. What a whole organization or everyone on the instance has is not shared with that person in particular, so it comes back by itself, and the person who blocks is told so.

### Only the person changes whom they know

Asking, accepting, refusing, blocking and changing a username are permissions: an agent proposes them, and the person decides.

## Consequences

Someone who was given a username by mouth can be reached without anyone learning anything else.

A person who mistypes a username is told that nobody has it, and cannot know whether they were blocked.

Someone who is blocked can guess it, because what was shared with them is gone. Wica does not hide that something is gone, only why.
