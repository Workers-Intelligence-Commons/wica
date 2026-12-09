# 0010. Wica is made of modules with ports and adapters

Status: accepted, 2026-12-05. Its sentence on which code imports adapters is replaced by [ADR 0032](0032-every-service-behind-a-port.md).

## Context

Wica runs on three platforms, which are Cloudflare, Compose for Node with Postgres, and local for Wica on a laptop. Other applications share parts of Wica. Storage, authentication, sync to the browser, live sockets, email and timers each have several implementations. With one package per implementation, each of these parts would become several packages.

## Decision

The Wica package of [ADR 0018](0018-packages-and-thin-applications.md) is made of modules, which are folders inside the package, not packages of their own. A module has one role. Each module declares a port, which is the module's contract, made of its operations and its closed set of failures. The module holds one adapter for each implementation of its port. For example, account storage has a Postgres adapter and a SQLite adapter, and sync has one adapter per platform for waking streams ([ADR 0011](0011-log-based-sync.md)). Each port has a conformance suite that every adapter runs.

Each platform has a composition root, which is the entry point of that platform in the sense of ADR 0018. A composition root chooses one adapter for each port and hands the adapters to the modules that use those ports. Apart from the conformance suites, which run every adapter, the composition roots are the only code that imports adapters. A provider is the set of adapters of one backend, such as Postgres or Cloudflare. A composition root picks the adapters of a provider together.

A module reaches another module only through that module's port. A dependency rule, checked with the repository's other checks, refuses any import that reaches inside another module or imports an adapter outside a composition root or a conformance suite.

## Consequences

Adding a platform or a backend means writing adapters and a composition root and running the conformance suites without touching the modules that use the ports.
