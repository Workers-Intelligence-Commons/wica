# 0024. Known Connectors come from a catalog in the code, and each Connector holds several accounts

Status: accepted, 2026-12-08

## Context

A Connector is a remote MCP server that a person or an organization connects ([ADR 0017](0017-protocols-at-the-edge.md)). Most people connect the same well-known services, and many people have several accounts on one service, for example a personal one and a work one.

## Decision

### The hub ships a catalog of known servers

The hub's code holds a catalog of known MCP servers. Each entry gives a service's name, the address of its official remote server and its sign-in method. The first entries are Notion, GitHub, Linear and Google (Drive, Gmail and Calendar), each where the service offers an official remote server. A person can still add any other server by its address.

The catalog changes with the code, and no migration writes it into the database.

### A Connector holds one account or more

A Connector holds one account or more on its server. Each account has its own credential, kept as a secret ([ADR 0013](0013-secrets.md)), and its own label. An agent sees each account as a separate set of tools, prefixed with the account's label.

## Consequences

Connecting a known service takes a sign-in and no address. A new entry in the catalog reaches every hub with the next release.
