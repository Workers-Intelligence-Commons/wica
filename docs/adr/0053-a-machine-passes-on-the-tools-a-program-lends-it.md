# 0053. A machine passes on the tools that a program running on it lends it, for the programs its person allows

Status: enforced, 2026-12-16. Tests show that the machine passes on no tool of a program its settings deny, asks its person about a program its settings do not decide, and adds the program to the allowed programs on an "always" answer. On the computer of a local Wica, [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) also has the machine ask its person before each use of a tool a program lends, whatever the settings allow, because nothing keeps that program away from Wica's files.

## Context

A machine offers four actions, and a new action needs a record that says why none of the four can carry its use ([ADR 0052](0052-a-machine-has-few-actions-and-every-use-composes-them.md)).

A program running on the machine can lend it tools that act through that program, for as long as it stays connected. For example, an editor that runs Wica as its agent lends the editor's files and terminal ([ADR 0017](0017-protocols-at-the-edge.md)). A file read through the editor then holds the text the editor has open, changes not yet saved included. A command run through the editor runs in the editor's terminal, where the person sees it.

None of the four actions of a machine can carry these tools. The action on files reads a file from the disk, so it misses the changes the editor holds. The action on commands runs a command on the machine, so the person who works in the editor does not see it. Nor can the action on Local servers carry them, because the machine starts a Local server from a configuration Wica holds ([ADR 0012](0012-environment-machines.md)), while a program that lends tools starts on its own and connects to the machine.

## Decision

### A machine passes on the tools a program lends it

While a program running on the machine stays connected, the machine offers Wica the tools that program lends it, as a fifth action beside the four of ADR 0052. The machine removes them when the program disconnects.

### The machine checks the program that lends the tools

The machine checks each program that lends it tools against its settings, which allow or deny programs by name. It passes on the tools of a program its settings allow, refuses those of a program they deny, and asks its person about any other program ([ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md)). One piece of code on the machine makes this check for every tool the program lends, as ADR 0052 asks of every action. A program's name identifies it and proves nothing, so the machine accepts such programs only from the person's own account on that computer. The settings allow no program by default.

## Consequences

Once a person allows their editor, an agent can work on files as the editor holds them and run commands where the person sees them.

Until the settings name a program, the machine asks its person about it each time it lends tools, and an answer for always writes the rule that ends these questions.

Any rule a program applies to its own tools still holds, because the machine decides only whether Wica may use them. For the same reason, the machine's rules on folders and commands do not limit what those tools do, so a person who allows a program relies on that program's own rules for its files and its terminal.
