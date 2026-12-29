# 0096. Only a button allows a call, and the four answers are the same everywhere

Status: followed, 2026-12-29. It replaces [ADR 0063](0063-a-sentence-of-the-person-answers-a-request-that-waits.md), and the section "“Always allow” gives yolo to exactly what was asked" of [ADR 0084](0084-a-person-answers-no-ask-or-yolo-and-only-a-person-widens-it.md). It does not change how a person accepts a new agent ([ADR 0074](0074-a-person-makes-an-agent-by-talking-with-it-before-it-exists.md)).

## Context

A person could answer a request for permission with a sentence, after which the agent could make the same call once without asking ([ADR 0063](0063-a-sentence-of-the-person-answers-a-request-that-waits.md)). Whether the sentence was an agreement was the reading of a model, so a sentence read wrongly let a call through.

A person could allow for good from a request, and could refuse for good only in the settings.

## Decision

### No sentence allows a call that waits

Only a button of the person allows a call that waits for them. A model never decides that it received an agreement.

A person may still write while a request waits. The call is then not made, and the agent reads what they wrote. If it makes the same call again, the request shows again with its buttons. In a channel, what they write is for the agent it names, or else for the only agent whose request waits there. When several wait and it names none, every request goes on waiting.

A call that the person must always answer themselves keeps waiting for the button while they write: erasing for good, making a secret, and a change of permission. The agent reads what they wrote once they answered.

### A request has the same four answers wherever it shows

They are "Allow once", "Always allow", "Refuse once" and "Always refuse".

"Always allow" sets yolo for all the agents of the person, on that action of that service or that machine, and nothing around it. "Always refuse" sets no on exactly the same thing.

### A lasting answer is offered only where it holds

Neither is offered for what erases for good, for a proposed change of permission, or for a call that a change of permission goes with. "Always allow" is not offered when someone else asked for the call, because a lasting answer would go to whoever asks next, nor when an answer above the person would still ask. Only the person the agent belongs to gives a lasting answer. A program has its own answers, so its requests offer none.

## Consequences

A sentence that a model misreads can no longer let a call through.

A person who dictates presses a button to allow a call.
