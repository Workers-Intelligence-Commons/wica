# 0064. A service that needs a registered client shows only where the server holds that client

Status: enforced, 2026-12-30, by tests that a service whose client the settings lack does not show and shows once they hold it, and that one that also takes a key shows with the key only until then, and by a browser test of the catalog with and without the clients. It replaces the section "Services that need a registered client wait for an administrator" of [ADR 0024](0024-connector-catalog-and-accounts.md). [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces where the client of a service is given, which is again the screen of the administrators.

## Context

Some services accept only an OAuth client registered with them beforehand, for example Google, Slack, Asana and Figma. Until now an administrator of this Wica gave that client in the interface, and the service showed "Coming soon" in the catalog until then. A person who saw "Coming soon" could do nothing about it, and the service looked broken.

## Decision

The client of such a service, its identifier and its secret, is a setting of Wica's server, as the clients of the identity providers are. The catalog shows the service only on a Wica whose server holds its client, and every sign-in to that service goes through that client. A service that also accepts another way to sign in, such as a key, shows on every Wica, with only the ways that work there.

## Consequences

A person sees only the services they can connect.

Adding the client of a service takes a change of the server's settings and a restart, which only whoever runs the server can do.
