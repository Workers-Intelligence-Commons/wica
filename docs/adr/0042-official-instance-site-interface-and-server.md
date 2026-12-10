# 0042. On the official instance, wica.app serves Wica's site, the interface lives under /space, and the server lives at api.wica.app

Status: enforced, 2026-12-10, by `packages/wica/test/cross-origin.test.ts`, which holds the server's CORS answers and its refusal of every other origin, `apps/web/test/browser/two-origins.browser.ts`, which plays a person signing in, writing and reading across two origins in Chromium under the interface's Content-Security-Policy, `apps/web/test/app.test.ts` and `apps/web/test/headers.test.ts`, which hold the build's server address and its policy, `apps/site/test/build.test.ts`, which holds the site's static build, its fonts and its own policy, and `packaging/cloudflare/test/pages.test.ts`, which holds the assembly of the site at every path and the interface under `/space` with each one's policy. The interface's single page is Expo's `output: "single"` and no check holds it. Nothing exercises a deployment: `packaging/fly/fly.toml`, `packaging/cloudflare/wrangler.pages.toml` and the redirect of `www.wica.app` follow the decision and wait for the records of a real deploy, which this record leaves out.

## Context

The official instance needs addresses for three things, which are Wica's server, its interface and its marketing site. The official instance is the Wica that the association runs for everyone, and a setting of Wica marks it ([ADR 0015](0015-official-instance.md)). The server is the program that answers Wica's API, its OAuth routes, its MCP and its machines. The interface is what a person uses in a browser. The marketing site presents Wica to a visitor, for example with its pricing, its blog, its documentation and its legal pages, and only the official instance has one.

Every address of the official instance is a name under the domain `wica.app`, which the owner of this repository holds. Its top-level domain, `.app`, is on the HSTS preload list that browsers ship, so a browser reaches `wica.app` and every name under it only over HTTPS.

Where the server runs depends on how much work one request takes. A request to an agent runs the model's turn and its tools, which takes more CPU time than the 10 milliseconds per request that the free plan of Cloudflare Workers allows.

## Decision

### The server is a program of its own, at api.wica.app on Fly.io

Wica's server runs as a program of its own, apart from the interface. On the official instance, it lives at `api.wica.app` and runs on Fly.io, which runs a program in a container without a CPU limit per request. Its Postgres database is on Neon, a service that runs Postgres for its customers and has a free plan. This record deploys nothing and buys nothing.

### The interface is a single-page application

The interface is always a single-page application, which is a set of static files that the browser loads once and that then calls the server's API. On the official instance, Cloudflare serves these files from its network for free.

### On the official instance, wica.app is the site, and the interface lives under /space

On the official instance, `wica.app` serves the marketing site, and the interface lives entirely under the path prefix `/space`, as in `wica.app/space/<owner>/<agent>`. The site owns every path of `wica.app` outside `/space`, so Wica needs no list of reserved path segments. `www.wica.app` redirects to `wica.app`, so the site has one address.

The site is a static site that Astro builds, as the owner chose. Astro is a framework under the MIT licence that builds a static site from components. The site lives in this repository as `apps/site`. It reuses the tokens and the icons of the WIC design system, and the crab of `packages/crab`, which is Wica's mascot. Cloudflare serves it for free, as it serves the interface.

### Every other instance has no site, and its interface lives at the root of its domain

A Wica that is not the official instance has no marketing site, so its interface lives at the root of that instance's domain. One build setting of the interface decides its path prefix, and that setting follows the setting of ADR 0015 that marks the official instance. The interface's addresses after that prefix are those of ADR 0041, which sets them with Expo Router.

### The server keeps its cookies on its own host and lets the interface call it with them

On the official instance, the interface at `wica.app` and the server at `api.wica.app` share the registrable domain `wica.app`, so a browser treats them as the same site and does not block the server's cookies as third-party cookies when the interface calls the API. The server sets its session cookies on `api.wica.app` alone, without a `Domain` attribute, so the browser sends them only to the server and never to the marketing site. The server's CORS answers name the interface's origin, `https://wica.app`, and allow credentials, so the interface calls the API with those cookies.

### The site loads no third-party script

The marketing site loads no third-party script, because it shares the origin `https://wica.app` with the interface. The API allows that origin with credentials, so any script on a page of the site could call the API with the person's cookies, as the interface does. To hold to this, the site and the interface each send their own Content-Security-Policy header, which lists what each one may load.

## Consequences

On the official instance, a person reaches Wica's site and Wica's interface under one name, `wica.app`. There, a visitor who is not signed in lands on the site at `/`. On every other instance, `/` is the interface.

In return, the official instance runs on three services, which are Cloudflare, Fly.io and Neon, and each of them can fail or change its prices.

The server and the interface of the official instance no longer share an origin. So where a record relies on Wica's own origin, for example for the redirect pages that [ADR 0038](0038-command-line-signs-in-by-pasting-a-code.md) accepts, that record now has to name the interface's origin apart from the server's.
