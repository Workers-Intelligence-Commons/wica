# 0031. The Cloudflare adapters pass their conformance suites in Miniflare before Wica deploys there

Status: accepted, 2026-12-08. [ADR 0043](0043-every-adapter-is-first-class.md) adds that these adapters stay first class although the official instance does not run on Cloudflare Workers.

## Context

An adapter of a port must pass that port's conformance suite, so that a module behaves the same on every platform ([ADR 0010](0010-modules-ports-adapters.md)). On Cloudflare, Wica stores its data in D1 and in Durable Objects, whose adapters run only inside Cloudflare's runtime. Miniflare runs that runtime on a developer's computer, with local D1 databases and Durable Objects.

## Decision

The D1 and Durable Object adapters run their ports' conformance suites in Miniflare, among the tests that `bun run ready` runs. Wica is not deployed to Cloudflare before these suites pass.

## Consequences

A difference between D1 and the other storage shows up in the tests rather than on a running instance. The tests of the repository need Miniflare, which comes with Wrangler.
