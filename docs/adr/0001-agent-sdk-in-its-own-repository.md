# 0001. The agent harness lives in its own repository

Status: accepted, 2026-12-05

## Context

The harness was split across many packages of this repository, mixed with the hub, and designed as a server that talks to clients. Other people could not reuse it, and every question about it also involved the hub.

## Decision

The harness and its default implementations move to their own repository, WIC Agent SDK, under the Apache-2.0 license, and are published. The applications stay here under the AGPL-3.0-or-later license and depend on the published SDK. The new harness is built in the SDK repository, while the current packages stay here until the hub has moved to the SDK.

## Consequences

A change the hub needs from the harness goes through a release of the SDK.

The Apache-2.0 license lets companies embed the SDK, which the AGPL would prevent for most of them.

The packages `protocol`, `client-react` and the four `transport-*` packages stay here until a later decision removes or reuses them.

In the SDK, the `harness` package replaces `core`, `runtime`, `mcp`, `skills` and `codecs`, and the `question-tools` package replaces `tools-user`.
