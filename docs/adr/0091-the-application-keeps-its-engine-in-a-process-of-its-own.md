# 0091. The desktop application opens one Wica, and keeps it running in a process of its own

Status: followed, 2026-12-29. Tests hold that a database of an earlier version is copied before it changes and that the copy opens again, that two programs never open one database, and what the application understands of its command. A trial of the whole application on a virtual screen, which `ready` does not run, holds the rest on Linux. On macOS and Windows nothing was tried. It adds to [ADR 0003](0003-wica-for-a-single-person.md) and [ADR 0025](0025-one-name-wica.md): the application, and no longer the command line, runs the local Wica.

## Context

An agent keeps its promises only while Wica runs: a reminder rings, a script looks, a long task goes on. A window is closed without a thought, and a page can stop answering.

A person who knows nothing about servers must still decide where their Wica is. That choice says who holds their conversations.

Earlier versions of the command line made local Wicas, whose databases hold everything their people have.

## Decision

### The first page asks where the person's Wica is

It offers three places: the Wica of the association, this computer, and another Wica by its address. Each one says in daily words what it means for the person. They can come back to this choice at any time. Choosing another place erases nothing of the one before.

### Closing the window stops nothing

The application stays beside the clock once its window is closed, and says so the first time. Quitting is a choice of its own. It says first what stops with it, reminders above all, and nothing stops until the person agrees.

### Wica runs apart from the windows

The local Wica, or the connection to a Wica elsewhere, runs in a process of its own. The application starts it, and starts it again when it ends by itself, after a longer wait each time. A window that stops answering stops no agent.

### It starts with the computer, without a window

Once the person has chosen a Wica, the application starts with their session and shows only its icon. They can turn this off. What was missed while the computer was off or asleep is done then ([ADR 0007](0007-agents-timers-notifications.md)).

### There is one application at a time

Opening the application again shows the window of the one that runs. This is also the way back to it where the desktop shows no icon beside the clock.

### A local Wica of an earlier version opens as it is

The application opens the database where the command line kept it. Before a new version changes a database, it makes a copy that can be opened again, and says where. Two programs never open the same database: the second one says that another runs.

## Consequences

Someone who only closes windows keeps their reminders, and a program they no longer look at keeps running.

The copies take room on the disk, and the person removes them when they want.
