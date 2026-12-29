# 0093. A long errand has a sheet on the wall of its room, which the person and the agent both change

Status: enforced, 2026-12-29, by the conformance suite of the agents' store, by a test of what several people and agents change at once and of who reads it, and by a browser test of the sheet, of its steps and of the story of a step that waits.

## Context

An errand such as a move takes weeks and many conversations. What was done and what is left is then spread over messages nobody reads again, and an agent that comes back to it remembers only a part.

## Decision

### One sheet hangs in a room, with ordered steps

A sheet has a title and steps. A step has a name that is always shown, and may have a description and things of the shelf of the same room ([ADR 0073](0073-each-room-has-a-shelf.md)). It is to do, waits for the person, or is done. A conversation without an agent has no sheet, since nobody would keep it.

### Whoever sees the room reads the sheet, and whoever may write there changes it

The sheet has no access of its own. What a person does on it is a tool of their agents, and the reverse ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)). An agent changes the sheet of its own room and of its channels without asking, as it does their shelf.

### No change is lost

A change names the sheet it was made from. When someone changed it meanwhile, the change is made again on what they left.

### A step that waits for the person is a story

It is shown to the person whose room it is, with what else waits for them. Their answer changes the step and is sent to the agent as their own message, with the rights and at the cost of any message of theirs. When the message cannot leave, the step waits again.

### The agent reads the sheet when it needs it

Nothing of the sheet is put in the agent's conversation by itself. The tools say when to read it.

### A sheet taken down can be put back

Taking a sheet down keeps it until another one is hung. The sheet goes with its room, in the trash and for good.

## Consequences

The whole sheet is written at each change, so its size is limited.

An agent that does not read the sheet can say something the sheet contradicts.
