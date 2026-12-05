# 0019. Wica uses the same tools as the SDK: Bun, oxlint and oxfmt

Status: accepted, 2026-12-05

## Context

Wica builds, lints, formats and tests with Vite+ (`vp`). The SDK uses Bun, oxlint and oxfmt only. The interface becomes an Expo application ([ADR 0018](0018-packages-and-thin-applications.md)), which Expo builds with its own bundler, Metro, and the hub becomes a Hono server that does not need Vite.

## Decision

Wica uses Bun for workspaces, scripts, tests and builds, oxlint for linting and oxfmt for formatting, like the SDK. Expo builds the interface, and Wrangler deploys the hub to Cloudflare. Vite+ is removed.

## Consequences

An agent works with the same commands in both repositories.
