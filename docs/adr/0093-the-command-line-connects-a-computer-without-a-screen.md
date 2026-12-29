# 0093. The command line connects a computer without a screen, by its own screens or by a script

Status: enforced, 2026-12-29, by the tests of the command line, which go through its screens and through a script on a built program, cut its connection and start it again, and by a check that refuses the code of a local Wica in it. What it asks of each system to start with the computer is written by tests, and no system was tried for it. It replaces what [ADR 0018](0018-packages-and-thin-applications.md) says of the command line, which had a local Wica and no terminal interface.

## Context

A server without a screen lends its tools to a Wica that runs elsewhere ([ADR 0012](0012-environment-machines.md)). Whoever sets it up sits at a terminal, often a distant one, or writes a script that no one watches.

A computer with a screen has the desktop application ([ADR 0091](0091-the-application-keeps-its-engine-in-a-process-of-its-own.md)).

## Decision

### It holds no Wica

The command line connects a computer, says where the connection stands, and lets editors and other programs reach a Wica ([ADR 0090](0090-programs-of-a-computer-share-one-place.md)). It runs no Wica, and holds none of its code.

### Its screens lead from nothing to a connected computer

They ask for the address of the Wica, show the code to approve, then ask for the name of the machine, the folders agents may use, and whether it starts with the computer. Each step says what it is for. Once connected, the same command shows the state of the connection.

### Everything on the screens is a command too

Without a terminal, or for a script, each step is a command with its options, which asks nothing, writes plain lines and ends with a code that tells success from failure.

### It uses no application of the computer

A computer without a screen has none to use. The command line carries nothing for it ([ADR 0095](0095-agents-use-the-applications-a-person-allows.md)).

## Consequences

Someone whose local Wica ran from the command line opens the desktop application, which finds it.

A computer with a screen can still be connected from the command line, with less to offer.
