# 0067. A command an agent runs has the rights of the person, and only the machine's settings limit it

Status: followed, 2026-12-23. It replaces what [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) says of the commands an agent runs on a computer, and the sentence of [ADR 0012](0012-environment-machines.md) that makes a sandbox an optional adapter. [ADR 0070](0070-a-computer-opens-its-shell-to-one-account.md) replaces what it says of the settings that decide which commands run.

## Context

Wica kept the commands of an agent away from its own files by closing them in a space of their own. That space needed lists kept by hand, such as the folders of browsers and the caches of package managers, and each program missing from a list broke either the protection or the command. The space was also easy to leave: a command could write in a project's script, which the person then ran outside the space.

## Decision

A command that an agent runs on a computer has the same rights there as the person who runs Wica. The machine's settings decide which commands run, which are refused and which ask the person first ([ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md)). The same holds for a Local server and for the tools a program lends. Wica adds no other limit, and says nothing that suggests one.

## Consequences

A person can allow a command in advance on every system. On the computer of a local Wica, a command that is allowed can read Wica's key and database, and so change permissions. A person who wants a real limit runs the machine under another user, in a container or on another computer.
