# 0025. Wica is the only name, and the word hub is gone

Status: accepted, 2026-12-08. [ADR 0079](0079-five-packages-and-five-applications.md) replaces the name of the server's package. [ADR 0091](0091-the-application-keeps-its-engine-in-a-process-of-its-own.md) moves the local Wica from the command line to the desktop application.

## Context

Several names stood for one product: Wica, "WIC hub", "the hub", and soon the name of the models the commons serves.

## Decision

Wica is the only name of the product, in the interface, the code, the packages and these records. The word hub is not used anywhere. The server is Wica itself: its package is `@workers-intelligence-commons/wica`, its client `@workers-intelligence-commons/wica-client` and its React hooks `@workers-intelligence-commons/wica-react`, and the Hub MCP is the Wica MCP.

The texts of the interface never name an internal part, and speak of what the person can do with Wica.

The models the commons serves appear in the interface as models among the others, under their own names.

### What a person's computer stored under the old name moves once

The local server stored its database in a file named `hub.sqlite` and its master key in a keychain entry named `wica-hub-master-key`. They are now named `wica.sqlite` and `wica-master-key`. At its start, the local server moves the old file and the old entry to their new names once, when it finds them, so a person who updates keeps their data and their secrets.

A machine's state file stored the address of its server under `hub`, and now stores it under `wica`. The file moves that one field once, when it is read, so a machine that already paired keeps its pairing.

## Consequences

Every package, folder, identifier, setting and record that says hub is renamed, and the earlier records are rewritten with the new words, because the change is a renaming and no decision of theirs changes. Where an earlier record cited a file of the branch main by its path, it describes that file instead, such as "the server's routes on the branch main", so no record names a path that says hub.
