# Working in Wica

This file gives an agent working in this repository what the code does not show.

## Decisions are records in `docs/adr`

Every architecture decision of Wica is a record in `docs/adr/`. Read the records that touch a change before you design it, because they hold the reasons the code does not show. `docs/adr/README.md` lists every record with its decision, so you can find those records there. A change that goes against a record needs a new record that replaces it, as the README describes, so bring such a change to whoever gave you the task instead of making it.

A record states rules and the reasons for them, not the implementation: no file, package, version, vendor or address appears in its Decision, unless the name is the decision itself. The values a rule needs live in the code, and the code cites the record's number where the rule holds. The record's status says what a check holds, in words, never where it lives.

One of these records moves the agent harness to its own repository, WIC Agent SDK ([ADR 0001](docs/adr/0001-agent-sdk-in-its-own-repository.md)). This repository holds the SDK as a git submodule in `vendor/wic-agent-sdk`, and the design of the harness is in `vendor/wic-agent-sdk/specs/architecture.md`. Wica receives the harness through SDK releases, so change the harness in the SDK repository, never by editing `vendor/wic-agent-sdk`.

## Wica is made of modules that each have a port

Each module of Wica has three parts, which are a port that states the module's contract, one adapter for each implementation of that port, and a conformance suite for the port ([ADR 0010](docs/adr/0010-modules-ports-adapters.md)). Every platform picks its own adapters, so a module works the same on all of them only if every adapter of a port behaves like the others. An adapter of a port must therefore pass that port's conformance suite. When you change what a port promises, update its suite in the same change.

## Every adapter counts as much as those of the official instance

Every adapter in this repository is first class, whether or not the official instance runs it ([ADR 0043](docs/adr/0043-every-adapter-is-first-class.md)). The official instance runs on Postgres, so the adapters of a local Wica on SQLite and of Cloudflare Workers with D1 and Durable Objects serve only the people who host Wica themselves. A bug in them therefore never shows on the official instance. Treat such a bug as you would treat a bug in the official instance. Keep these adapters passing their conformance suites as well, even when a change only concerns the official instance.

## The interface has its own rules

Every change to what a person sees in Wica follows the skill [`wica-interface`](.claude/skills/wica-interface/SKILL.md), which adds the rules of Wica's interface to those of the WIC design system.

## The owner chooses every new dependency

A new third-party package, or a package swapped for another, is a choice the owner of the repository makes. Before you add or replace a dependency, bring the candidates to whoever gave you the task, each with what it does, how well it is maintained and its licence, and wait for the choice. Research may recommend one, but the recommendation is not the choice.

## Development calls only one model

While Wica is in development, the only model it may call is Mistral 5 Nano, which OpenRouter names `mistralai/mistral-5-nano`. This holds for every call made to try, test or demonstrate Wica. The demonstration model calls no provider, so it stays allowed. Only the owner of the repository allows another model, so when a task seems to need one, ask whoever gave you the task and make no call meanwhile.

## Rules are enforced by checks

The architecture rules of this repository are enforced by checks, which are the dependency rules in `.dependency-cruiser.cjs`, the conformance suites, the schema parity test between Postgres and SQLite ([ADR 0009](docs/adr/0009-storage-parity.md)), and the sync simulation ([ADR 0011](docs/adr/0011-log-based-sync.md)). When a check fails, change the code until it passes. Change a check only when the rule it enforces has changed. A new rule goes into a check rather than into a text such as this file.

## Bun runs the scripts, and `bun run ready` runs the checks

Wica uses the same tools as the SDK ([ADR 0019](docs/adr/0019-tooling-like-the-sdk.md)): Bun for workspaces, scripts, tests and builds, oxlint for linting and oxfmt for formatting. Expo builds the interface, and Wrangler deploys Wica to Cloudflare.

Run `bun run ready` before you say that a change is done. It runs every check of the repository: type checking, oxlint, oxfmt, the tests, the dependency rules, the license check, and the browser checks of the interface, which need Chromium or Google Chrome installed on the computer (or `WICA_CHROMIUM` set to its program).
