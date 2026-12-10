# 0037. Wica has one version, and every application it ships carries it

Status: enforced, 2026-12-09, by tests that hold that the compiled command line prints the repository's version, that the health answer carries it, that the settings page names it, and that both images of the Docker deployment take it as their tag and their label; except the rules for raising the version and tagging a release, which are followed by whoever makes a release and which no check holds.

## Context

Wica ships several applications that talk to each other, so a person who runs the command line of one release against the server of another needs to know whether the two still understand each other. The command line runs on a person's computer and signs in to a server, and the machine that the command line pairs with that server talks to it through its own protocol ([ADR 0012](0012-environment-machines.md)). The server runs from the Compose image or on Cloudflare, and the interface ships with it.

Those applications are what Wica ships, and its packages are their parts. The packages of this repository are assembled into the applications ([ADR 0018](0018-packages-and-thin-applications.md)), and every package except the client of [ADR 0008](0008-wica-api-and-client.md) is private, so npm refuses to publish it.

Until this record, no application could tell which release it came from, because every package said `0.0.0` and the repository itself had no version.

## Decision

### The version of Wica lives in the root package.json

Wica has one version, written in the `version` field of the `package.json` at the root of the repository. The first version is `0.0.1`. The private packages keep `0.0.0`, because nobody installs them on their own. A package that Wica publishes takes the version of Wica when it is published, and today that package is the client of ADR 0008.

### Every application reads the version at build time

The build writes the version of Wica into every application it makes. The command line prints it for `wica --version`, the Compose image carries it as its tag and its label, and the server gives it on its health route and shows it in Settings, whether it runs from the image, on Cloudflare or on a person's computer. A machine that the command line runs carries the version of the command line.

### The version follows semantic versioning, where a break is what breaks for the people who run Wica

The version is written `MAJOR.MINOR.PATCH`, as semantic versioning defines it. The patch number goes up for a release that only fixes, and the minor number goes up for a release that adds something. The major number goes up when a release breaks something for the people who run Wica, for example when a command line or a machine of the previous release can no longer talk to the new server, or when a self-hosted Wica needs a manual step to update. Semantic versioning lets any release before `1.0.0` break something, so until then Wica raises the minor number for a release that breaks.

### A tag marks a release

A release is the commit tagged `vMAJOR.MINOR.PATCH` after the version in the root package.json was raised to that number. How a release is built and published, and where its files go, is decided in a later record.

## Consequences

A person reads from two numbers whether their command line and their server go together. A server can also name the version that a command line must reach.

In return, every release raises the version of every application, so an application can change number while its own code did not change.

The build of each application also has to read the root package.json, which ties every application to the repository it is built in.
