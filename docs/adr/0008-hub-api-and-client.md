# 0008. The hub has one public API and one published client

Status: accepted, 2026-12-05

## Context

Clients need two things from the hub: to act (send a message, decide on a pending permission, interrupt, create an agent, change a setting) and to read and stay current (the person's agents, a conversation's journal as it grows). Today, actions go through the HTTP routes of `apps/hub/src/server/app.ts`. Reading goes through database sync, which is Electric on Compose and the Durable Object sockets on Cloudflare, hidden behind `apps/hub/src/client/sync/index.ts`.

## Decision

The hub has one public API. Actions are an HTTP API in JSON, the same for every client. Reading is one contract, which gives everything from a position and then the live changes, with one implementation per platform hidden behind it.

One client library wraps both and is published as `@workers-intelligence-commons/wica-hub-client`, so that the web application, the command line, the desktop application and other people's applications all use the same code. A test runs the client against a real hub in single-person mode, so that a change to the API that the client does not follow fails that test.

Other protocols translate to and from this API at its edge, as [ADR 0017](0017-protocols-at-the-edge.md) decides.

## Consequences

Clients keep the local cache, self-updating lists and offline reading that database sync gave them.

The current `client` package becomes `@workers-intelligence-commons/wica-hub-client`. The `protocol` and `transport-*` packages lose their role, except for the idea of `transport-inbox`, which a machine uses. That idea is a connection the machine opens.
