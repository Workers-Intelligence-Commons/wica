# 0024. Known Connectors come from a catalog in the code, and each Connector holds several accounts

Status: accepted, 2026-12-08. Its section "Services that need a registered client wait for an administrator" is replaced by [ADR 0064](0064-a-service-that-needs-a-registered-client-shows-only-where-the-server-holds-it.md), and [ADR 0062](0062-a-suite-connects-several-services-with-one-sign-in.md) adds suites to its catalog.

## Context

A Connector is a remote MCP server that a person or an organization connects ([ADR 0017](0017-protocols-at-the-edge.md)). Most people connect the same well-known services, and many people have several accounts on one service, for example a personal one and a work one.

The MCP specification lets a client register itself with a server's authorization server, so Wica can sign in to most servers with no setup. Some services refuse that registration and accept only an OAuth client registered with them beforehand, for example Google for Drive, Gmail and Calendar, and GitHub, whose OAuth needs an application registered with GitHub.

## Decision

### Wica ships a catalog of known servers

Wica's code holds a catalog of known MCP servers. Each entry gives a service's name, the address of its official remote server and its sign-in method. The first entries are Notion, GitHub, Linear and Google (Drive, Gmail and Calendar), each where the service offers an official remote server. A person can still add any other server by its address.

The catalog changes with the code, and no migration writes it into the database.

### A Connector holds one account or more

A Connector holds one account or more on its server. Each account has its own credential, kept as a secret ([ADR 0013](0013-secrets.md)), and its own label. An agent sees each account as a separate set of tools, whose names start with the Connector's name and the account's label, for example `notion_work__search`. The tools of two accounts therefore never share a name, even on the same server.

### A person can share a Connector

A person may share a Connector they own with an organization where they are an admin or an owner. Only an administrator of this Wica may share a Connector with this Wica, which means every person on it, because that choice reaches everyone. The agents of those people then use its tools with the person's accounts, as they use a Connector their organization or this Wica owns.

### Services that need a registered client wait for an administrator

For each service that accepts only a registered OAuth client, an administrator of this Wica gives the client identifier and the client secret that the service issued. Wica keeps both as secrets of the instance, and every sign-in to that service on this Wica goes through that client. Until an administrator gives them, the service shows "Coming soon" in the catalog, unless it offers another way to sign in, such as GitHub's personal access token.

## Consequences

Connecting a known service takes a sign-in and no address. A new entry in the catalog reaches every server with the next release. Each Wica that wants Google's services registers its own client with Google.
