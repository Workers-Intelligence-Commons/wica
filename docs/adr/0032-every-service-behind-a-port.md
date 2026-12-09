# 0032. Everything outside the agent's own logic sits behind a port, and the platform folder assembles the adapters

Status: accepted, 2026-12-09. It replaces the sentence of [ADR 0010](0010-modules-ports-adapters.md) that lets only the composition roots import adapters.

## Context

The people who run Wica run it on different setups. One runs it on a laptop with SQLite, a company runs it with Postgres and its own directory, and another runs it on Cloudflare with D1 and Durable Objects. The same service, such as storage, email, sign-in, secrets or timers, therefore has a different implementation on each setup.

ADR 0010 makes Wica modules with ports and adapters, and lets only the composition roots, the entry points of each platform, import adapters. In practice, the three composition roots share most of their choices. The server's `packages/wica/src/platform/` folder holds those shared choices, such as the SQLite, Postgres and Cloudflare providers, and the dependency rule already lets it import adapters, though no record said so.

## Decision

Everything that is not the agent's own logic sits behind a port, with one adapter for each setup and a conformance suite that every adapter passes. The agent's own logic is what the WIC Agent SDK holds ([ADR 0001](0001-agent-sdk-in-its-own-repository.md)). Storage, authentication, email, secrets, timers, sync, connections to machines, model access and Connectors are all services behind ports.

The platform folder of the Wica package is the composition layer the platforms share. It may import adapters, and it assembles them into providers and into a running Wica. The entry points of the applications choose a provider and pass their configuration to it. Apart from the platform folder and the conformance suites, no code imports an adapter, and the dependency rule checks this.

## Consequences

A new setup for a service means a new adapter that passes the port's suite, without touching the modules that use the port. The three applications stay thin, because their shared choices live in one place. A change in the platform folder reaches every platform at once, so its tests run against each provider.
