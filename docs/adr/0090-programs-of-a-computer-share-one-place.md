# 0090. The programs of a computer share their common code beside the machine

Status: enforced, 2026-12-29, by a check that refuses an import from one application to another and an import of the server's code in the command line, and by the tests of the two commands in both programs. It settles where the code that [ADR 0079](0079-five-packages-and-five-applications.md) shares between the two programs lives.

## Context

A person reaches their agents from an editor and signs in to a Wica elsewhere from two programs, the desktop application and the command line ([ADR 0079](0079-five-packages-and-five-applications.md)). Both also check an address, claim the machine's place on the computer and say why something failed. An application cannot import another one, so code that both need has to be in a package.

What the two share is about a person's computer. The machine is the package that serves a Wica from a person's computer.

## Decision

### What both programs of a computer do lives with the machine, apart from it

The commands for editors and for signing in, the choice of a Wica by its address, the words for each failure and the reading and writing of the programs' files are in the package of the machine, under an entry of their own. The machine itself never imports this entry, so a program that only runs a machine does not carry the commands.

### This shared part holds no Wica

It reaches a Wica through its public interface, as any client does. It never imports the server, so the command line cannot receive the code of a local Wica through it.

### An application brings what differs

Where a command must start a Wica that does not run, or find the local one, the application gives the way to do it. The shared code names neither application.

## Consequences

A change to the way an editor reaches Wica reaches both programs at once.

The package of the machine holds code that is not the machine. Its two entries keep them apart.
