# 0108. A Wicamarade has a look, its crab's clothes and its room's decoration, which it and its person change

Status: enforced in part, 2026-12-30, by the conformance suite of the agents' store for how a look is written, and by tests that each change is undone whoever made it, that putting everything back is undone too, that an image taken down stays wherever else it is kept, and that only whoever manages a Wicamarade, and itself, changes its look. A browser check holds that an image hangs and that a change the Wicamarade made says so. No check holds how the decoration is drawn, nor that it gives way to what is read and pressed.

## Context

The crab of a Wicamarade is drawn from its identifier, and every room has the same bare wall. Nobody chose either of them, so a person with several Wicamarades cannot make one theirs, and a Wicamarade has nothing of its own to show.

## Decision

### The identifier draws the crab until someone chooses otherwise

A choice replaces one part of what the identifier draws: the colours, the hat, the ink of the hat or what the crab wears besides. The rest stays as drawn, so a crab nobody dressed does not change. Every crab keeps a hat, and a hat never takes the ink of the shell under it. The crab wears the same in every place that shows it, for everyone who sees it.

### A room has a wall, places and one image

The wall is bare paper or one of the inks of the design system. Objects drawn by Wica stand in a few numbered places, so that putting one somewhere is a choice and not a gesture. One image of the person's own hangs beside them.

### Decoration gives way to what is read and pressed

The name of the room and the papers on its wall take the room they need, and decoration has what is left. An object that does not fit whole is not shown there. On a painted wall, what is read or pressed is either in the colour made for that ink or on a paper of its own. Nothing in the decoration moves.

### The Wicamarade changes its own look by itself

Whoever manages a Wicamarade changes its look, and each change is a tool of their agents ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)). A Wicamarade changes its own without asking and without being asked, and the description of its tools says so. For the look of another Wicamarade it needs the same agreement as for any other change. Its conversation then shows what it changed, and the place where a person changes the look says who made the last change and when.

### Every change can be undone

Wica keeps what was there before each change, whoever made it, up to a limit. One press undoes the last change, the one the person has before them: when another came meanwhile, nothing is undone and they are told. One press puts everything back to the start. Putting everything back is itself a change, so it can be undone. Undoing cannot.

### No change is lost

A change names the look it was made from. When someone changed it meanwhile, the change is made again on what they left, as for the sheet of an errand ([ADR 0102](0102-a-long-errand-has-a-sheet-on-the-wall-of-its-room.md)).

### The image is a file of the room that can run nothing

It follows the rules of the files of a conversation ([ADR 0072](0072-files-live-in-a-store-of-their-own.md)): whoever sees the room may read it, the limits on size hold for it, and it goes with the room. Only a format that every browser draws and that holds nothing to run is hung. An image that something else of the conversation names, or that comes from another one, is copied, so that taking it down takes it from nowhere else. A file is kept as long as undoing can bring it back, and removed after.

## Consequences

An image that was replaced still counts in the space of its person until enough changes were made after it.

On a phone, a long name leaves no room for decoration on the wall. The window where the look is changed shows it whole.

The look is written whole at each change, with what was there before, so the number of changes kept is limited.
