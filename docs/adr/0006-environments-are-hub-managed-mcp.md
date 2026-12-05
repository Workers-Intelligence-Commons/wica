# 0006. Environments are MCP servers the hub manages

Status: accepted, 2026-12-05

## Context

Agents work on machines, with their files, terminal and code. The harness knows only tools, and a tool list that changes breaks the prompt cache.

## Decision

An environment is a machine that runs tools for the hub. The hub exposes a single MCP server to the agents, the Machines MCP ([ADR 0017](0017-protocols-at-the-edge.md)), and each call to it names the machine in a parameter, so the tool list stays the same however many machines are online. An environment announces itself to the hub when it comes online.

The hub reaches an environment in three ways, all first-class. The machine can open a WebSocket to the hub and carry standard MCP messages through it, so it needs no open port. The hub defines that transport itself, because no MCP transport lets a server open the connection to its client. The hub can connect over HTTP to an MCP server on a machine the person owns. The hub can also go through an external tunnel such as Cloudflare Tunnel or Tailscale.

Long commands follow the MCP Tasks extension.

The file and terminal tools of a machine live in the `machine` package of this repository, never in the SDK. That package replaces `tools-node`.

## Consequences

An environment keeps no conversation state. [ADR 0012](0012-environment-machines.md) lists what it keeps.

A machine behind a home router needs no configuration of the router.
