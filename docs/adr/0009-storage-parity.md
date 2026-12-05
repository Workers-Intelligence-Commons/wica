# 0009. Postgres and SQLite storage are kept equal by tests

Status: accepted, 2026-12-05

## Context

The hub must store its data in both Postgres and SQLite. Postgres lets the hub leave Cloudflare and lets a company host the hub on its own Postgres. SQLite is what D1, Durable Objects and the local hub use. Drizzle has one table builder per dialect and no shared table definition, so each storage port has one implementation per dialect.

## Decision

Two checks keep the implementations equal. Each storage port has one conformance suite, which tests the port's behavior and runs against every implementation of that port. For the Postgres implementations, the suite uses PGlite, an embeddable build of Postgres, in place of a Postgres server. A schema parity test reads both Drizzle schemas through `getTableConfig` and fails when a table or a column exists on one side only, or when the two sides give a column types that do not match.

## Consequences

The query code stays written once per dialect, but two implementations cannot differ on a behavior their conformance suite tests, or define different tables, without a test failing. A new storage implementation, for any backend, runs the same conformance suites.
