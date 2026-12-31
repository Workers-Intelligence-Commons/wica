# 0052. A machine offers four actions, each run and checked in one place, and every use of Wica composes them

Status: enforced, 2026-12-16. A check fails when any part of the machine other than the code of an action starts a process, touches the file system or opens a network connection, apart from the machine's own settings, state, key, pairing and socket, and tests show that each action refuses what the settings deny even when called directly. [ADR 0070](0070-a-computer-opens-its-shell-to-one-account.md) replaces what it says of the rules a machine checks a command against.

## Context

A machine acts on a computer that a person controls ([ADR 0012](0012-environment-machines.md)), so each thing it does must stay within what that person allows. To hold this, the machine checks what it does against its settings, and asks its person about what its settings leave undecided ([ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md)).

Each use Wica makes of a machine could bring its own way to act on it, with its own checks. An agent's tools act on the machine's files, commands and Local servers, Wica reaches model servers ([ADR 0049](0049-model-servers-reached-directly-or-through-a-machine.md)) and Connectors through it, and Wica may later give agents tools that reach a server through it too ([ADR 0047](0047-machines-forward-http-requests.md)).

Two ways to do the same thing drift apart. A bug fixed in one of them stays in the other. A check that one of them makes can also be missing from the other, and on a machine such a gap lets a request go further than its person allowed.

## Decision

### A machine offers four actions

A machine reads and writes files, runs commands, runs its Local servers and calls their tools, and forwards HTTP requests ([ADR 0047](0047-machines-forward-http-requests.md)). Its Local servers are the MCP servers that run on that machine only ([ADR 0012](0012-environment-machines.md)). Since [ADR 0053](0053-a-machine-passes-on-the-tools-a-program-lends-it.md), a machine also passes on the tools that a program running on it lends it, as a fifth action. Wica acts on a machine through these actions only, and besides them the machine only describes itself to Wica.

### Each action is run and checked in one place

Each action is carried out on the machine by one piece of code. That same code checks the action against the machine's settings, and asks the machine's person when the settings do not decide. On Wica's side, each action reaches the machine through one path, and that path checks who may use the machine.

### Every use composes the actions

A use of Wica that needs a machine, such as a model server, a Connector or a tool given to agents, is built from the four actions, alone or together. It adds no other way to reach the machine, and no check of its own that an action already makes. For example, a request to a server always goes through forwarding.

### A new action needs its own record

Wica adds a new action to machines only when none of the four can carry a use. A record then says why none can, and how the new action is checked.

### A command is not a way to forward

Wica never runs a command to reach a server for a use of its own. A command that an agent runs on a machine can still open a network connection itself, and the machine checks that command against its rules on commands, as it checks every other command. The destinations that forwarding allows do not limit it.

## Consequences

A check added to an action holds at once for every use of that action. Likewise, a bug fixed in an action is fixed for every use of it.

A new use of a machine needs less code, since it reuses an action that is already checked.

A person who lets agents run a command that reaches the network gives them a way to reach the network that the list of destinations does not limit.
