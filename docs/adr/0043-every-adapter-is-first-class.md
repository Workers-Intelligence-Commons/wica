# 0043. Every adapter in this repository is first class, whether or not the official instance uses it

Status: followed, 2026-12-09. Each adapter runs the conformance suite of its port, which lives in `packages/wica/src/*/conformance.ts` or `packages/machine/src/*/conformance.ts` and which the tests of `packages/wica/test` and `packages/machine/test` run on every adapter. The storage adapters run it on Postgres through PGlite, on SQLite through `bun:sqlite`, and on D1 and Durable Objects in Miniflare. It adds to [ADR 0031](0031-cloudflare-adapters-tested-in-miniflare.md).

## Context

A port of Wica can have several adapters, one for each platform that Wica runs on ([ADR 0010](0010-modules-ports-adapters.md)). For example, a local Wica keeps its data in SQLite, a Wica run with Compose keeps it in Postgres, and a Wica on Cloudflare Workers keeps it in D1 and in Durable Objects.

The official instance runs only some of these adapters. Its server runs on Fly.io with Postgres on Neon ([ADR 0042](0042-official-instance-site-interface-and-server.md)), so it never runs the SQLite, D1 or Durable Object adapters. A bug in those adapters therefore reaches only the people who host Wica themselves.

## Decision

### Every adapter is first class

Every adapter that lives in this repository is first class, whether or not the official instance uses it. Being first class means that Wica treats a bug in the adapter as a bug in the deployment of the official instance. This covers the adapters of a local Wica on SQLite, of Compose with Postgres, of Cloudflare Workers with D1 and Durable Objects, and every other adapter, including those added later.

### Every adapter keeps passing its port's conformance suite

Each adapter keeps passing the conformance suite of its port, as ADR 0010 and [ADR 0031](0031-cloudflare-adapters-tested-in-miniflare.md) require. In particular, the adapters of D1 and Durable Objects keep passing their suites in Miniflare among the tests of `bun run ready`, even though the official instance does not run on Cloudflare Workers.

## Consequences

A person who hosts Wica on any platform of this repository gets the same care as the people who use the official instance.

In return, whoever changes a port has to update all its adapters, including those that the official instance never runs.
