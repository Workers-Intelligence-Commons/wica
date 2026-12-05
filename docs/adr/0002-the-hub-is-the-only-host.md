# 0002. The hub is the only host, and other machines are clients and hands

Status: accepted, 2026-12-05

## Context

Every place a person uses Wica from must share one logic and one state. A person uses Wica from a browser, a command line, a desktop application and an editor, and runs agents on several machines.

## Decision

The hub is the only place that runs the harness and holds state, which covers accounts, agents, conversations, credentials and the configuration of MCP servers. That configuration includes the Local servers that run on one machine only, so a person configures them once for all their machines ([ADR 0012](0012-environment-machines.md)). Every other machine is a client, a hand that runs tools for the hub, or both. So a machine keeps no conversation state. It keeps only its settings, its own state, its key and the processes it runs ([ADR 0012](0012-environment-machines.md)).

The command line always talks to a hub. When it has none, it hosts one locally, so that every part of Wica can run on a single machine. With a local model, that machine needs no other machine.

## Consequences

The hub must run on a laptop, without Postgres or Cloudflare, with local storage adapters.

The desktop application is a client and a hand of a hub, never a second host.
