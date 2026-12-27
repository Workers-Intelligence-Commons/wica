# 0079. Wica is five packages and five applications, and a machine shares only the protocol with the server

Status: not yet followed, 2026-12-27. The five packages are in place, and a check refuses an import that goes against the directions between them. The desktop application does not exist yet, so the command line still runs the local Wica, and is the only one to have the commands for editors and for signing in. It replaces the parts of [ADR 0018](0018-packages-and-thin-applications.md) that make every piece a package and that list the applications, the name of the server's package in [ADR 0025](0025-one-name-wica.md), and the list of applications in [ADR 0044](0044-apps-and-packaging.md). It adds the desktop application to the section of [ADR 0017](0017-protocols-at-the-edge.md) on editors.

## Context

[ADR 0018](0018-packages-and-thin-applications.md) made every piece a package, so code that a single application used became a package too, such as the reading and writing of its JSON files.

Two programs run on a person's computer. One is for a computer with a screen, where a person may want the whole of Wica without a server elsewhere. The other is for a server without a screen, which lends its tools to a Wica that runs elsewhere ([ADR 0012](0012-environment-machines.md)). Both need the same machine.

A server and a machine speak one protocol ([ADR 0046](0046-machine-link-binary-versioned-protocol.md)). When the protocol lives with the machine, the server depends on code made for a person's computer.

## Decision

### Code is a package when several applications share it

Five packages hold what the applications share:

- `core` is Wica itself, with its modules, their ports and their adapters ([ADR 0010](0010-modules-ports-adapters.md)). It also holds the protocol that a server and a machine speak.
- `client` is how a program reaches Wica from outside. It runs in a browser.
- `react` is what the interfaces written with React share, those of later mobile applications included.
- `crab` is the drawing of the crab.
- `machine` is everything that serves a Wica from a person's computer through the protocol: the tools, the permissions checked on that computer, pairing and keys.

Code that a single application uses lives in that application.

### There are five applications

- `web` is the interface.
- `server` is Wica for the people who host it.
- `site` is the site of the official instance.
- `desktop` is Wica on a computer with a screen. It runs a local Wica and the machine.
- `cli` connects a server without a screen to a Wica, as a machine.

### An editor and a sign-in work from both programs of a computer

A person can let their editor reach their agents, with `wica acp`, and sign in to a Wica that runs elsewhere, with `wica login`, from the command line and from the desktop application alike. Both applications share the code of the two commands. This adds the desktop application to what [ADR 0017](0017-protocols-at-the-edge.md) places in the command line, and the way an editor reaches Wica stays as that record decides.

### A machine takes only the protocol from the core

The machine depends on the core for the protocol alone, and the core never depends on the machine. The protocol itself reaches nothing else of Wica, so a program that runs a machine does not carry the rest of the core.

### Nothing of the server reaches the browser

The client, what the interfaces share and the interface itself import nothing from the core.

## Consequences

A server can be built without any code that acts on a person's computer.

A change to the protocol happens in the core, and both ends receive it at once.

Code that starts in one application has to move into a package on the day a second application needs it.
