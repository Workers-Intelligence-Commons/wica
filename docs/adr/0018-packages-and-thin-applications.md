# 0018. Everything is a package, and applications only compose packages

Status: accepted, 2026-12-05. [ADR 0079](0079-five-packages-and-five-applications.md) replaces the sentence that makes every piece a package, and the list of the applications. [ADR 0093](0093-the-command-line-connects-a-computer-without-a-screen.md) takes the local Wica out of the command line, and gives it screens.

## Context

Wica runs as a server on Cloudflare, on Compose and locally, and people reach it from the web, phones, a desktop application, the command line and editors. The same pieces appear in several of these: Wica, the machine that runs tools, the interface and the client.

## Decision

Every piece is a package, and an application is a composition of packages with no logic of its own.

- Wica is a package. Its modules stay folders inside it, with the ports and adapters of [ADR 0010](0010-modules-ports-adapters.md). It is a pure server written with Hono: the public API, sync, the Wica MCP, the Machines MCP and the OAuth server. Cloudflare and Compose are entry points that choose its adapters.
- The machine of [ADR 0012](0012-environment-machines.md) is the `machine` package.
- The interface is one Expo application in React Native, built for iOS, Android and the web. Its components come from the design system, `vendor/wic-design-system`, which also holds the design tokens.
- `@workers-intelligence-commons/wica-client` is plain TypeScript with sync and a local cache behind an adapter, and the client keeps TanStack DB with its own collection for the streams of [ADR 0011](0011-log-based-sync.md). React hooks over the client form their own package, shared by every build of the interface.

The applications are:

- the Cloudflare and Compose deployments of Wica, with the web build of the interface on a CDN or behind Compose's reverse proxy;
- the mobile application, the Expo build for iOS and Android;
- the desktop application, Electron around the web build, which runs the machine package and, for a fully local use, the Wica package inside its own process, without a separate binary;
- the command line, which runs a local server and a machine, serves the web build and opens it in the browser, and holds `wica acp` ([ADR 0017](0017-protocols-at-the-edge.md)). It has no terminal interface.

The SDK is a git submodule in `vendor/wic-agent-sdk`, as the design system is.

## Consequences

A change of behavior happens in a package and reaches every application that composes it.
