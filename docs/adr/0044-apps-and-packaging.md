# 0044. apps/ keeps only the applications, and packaging/ holds everything that describes a deployment

Status: enforced, 2026-12-10, by a test that refuses any folder under `apps/` that is not an application, and any file that describes a deployment outside `packaging/`. What the Fly configuration holds stays unexercised until the server deploys, which [ADR 0042](0042-official-instance-site-interface-and-server.md) prepares. [ADR 0079](0079-five-packages-and-five-applications.md) replaces the list of the applications.

## Context

Today `apps/` holds four folders: `web` (the interface), `cli`, `cloudflare` and `compose`. The two last are not applications: they are deployments of Wica, and they mix application code with the files that describe the deployment, the Wrangler configuration in `apps/cloudflare` and the Dockerfile, docker-compose.yml and Caddyfile in `apps/compose`, with the end-to-end Docker suite in `apps/compose/e2e`. [ADR 0018](0018-packages-and-thin-applications.md) already says an application only composes packages and that Cloudflare and Compose are entry points that choose its adapters.

## Decision

### apps/ keeps only the applications

`apps/` holds the applications and nothing else: `web` (the interface), `server` (one server with a Bun/Node entry and a Cloudflare Workers entry), `cli`, and later `site` (the showcase site).

### packaging/ holds everything that describes a deployment

A new `packaging/` folder holds every file that describes how Wica deploys:

- `docker`: the Dockerfile, the docker-compose.yml and the Caddyfile;
- `cloudflare`: the Wrangler configuration;
- `fly`: the Fly.io configuration;
- `binaries`: the CLI builds.

### The end-to-end Docker suite moves to packaging/docker

The end-to-end Docker suite leaves `apps/compose/e2e` and moves to `packaging/docker`, next to the files it exercises.

## Consequences

A deployment change happens in one place, `packaging/`, and never touches application code. The server has one home with two entries instead of two applications that can drift apart. The move touches imports, scripts and the paths of the checks until the folders are in place.
