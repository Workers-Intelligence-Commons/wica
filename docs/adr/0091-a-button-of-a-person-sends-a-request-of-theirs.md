# 0091. A button of a person sends a request of theirs, which waits a few seconds

Status: enforced, 2026-12-29, by the conformance suite of the store of buttons, by a test of whose each button is and where it may write, on one server and with each person's agents apart, and by a browser test of a press, a press taken back and a page left while a press waits.

## Context

A person asks the same thing often, such as what is new in their mail. Writing it again each time costs the most to someone for whom typing is an effort, and a suggestion that Wica would write by itself is not what they meant.

A request that leaves at one press also leaves by mistake at one press, and what an agent does with it cannot always be undone.

## Decision

### A button belongs to one person and writes in one room

A button holds a name, a request and the conversation it goes to. It is seen, used, changed and removed by its person alone, even in a room they share. Making one asks the authorization ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)) whether the person may write there.

### A press sends the person's message, with no right of its own

What a press sends is a message of the person, the same as if they had typed it, and it is allowed or refused as that message is when it leaves. A button of a room the person lost sends nothing, and is not shown.

### The request waits before it leaves

A press holds the request on the person's device for a few seconds, during which it can be taken back, and nothing was then sent. Taking back is never the undoing of something an agent has begun. A page left meanwhile sends the request, because the person did not take it back.

### An agent makes a button only for its own person, in its own room

Making a button is a tool of the person's agents ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)). An agent makes one for its own room, and none when someone else asked for its turn, since a button is a sentence its person will send without reading it again.

### A button goes with its room

Erasing a room erases the buttons of everyone that lead to it. A room in the trash keeps them.

## Consequences

A request from a button reaches the agent a few seconds after the press.

A device that loses its power while a request waits loses that request.
