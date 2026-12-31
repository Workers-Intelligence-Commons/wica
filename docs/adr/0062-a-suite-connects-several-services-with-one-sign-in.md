# 0062. A suite connects several services of one vendor with one sign-in

Status: enforced, 2026-12-30, by tests that one sign-in to a suite makes one Connector for each service with the access of all, that a service still connects alone, that one connected before joins its suite, and that a suite names only services of one vendor in the catalog. No real vendor was tried. It adds suites to the catalog of [ADR 0024](0024-connector-catalog-and-accounts.md).

## Context

Some vendors run one remote MCP server for each of their services, for example Google for Gmail, Calendar, Drive, Docs and Sheets. A person who uses these services together has to connect each one apart, and signs in to the same account each time. The services of such a vendor share one authorization server, so one sign-in can ask for the access of all of them at once.

## Decision

### The catalog gathers the services of one vendor into a suite

A suite is an entry of the catalog that names several services of one vendor, which share one sign-in. The person connects the suite once: one sign-in asks for the access of every service in it, and Wica makes one Connector for each service, which all use the account of that sign-in.

### Each service of a suite stays a Connector of its own

The person gives each service of a suite to an agent, takes it away, or disconnects it, as with any other Connector. A service can still be connected alone, without its suite.

### An administrator registers one client for a whole suite

When the vendor of a suite accepts only a registered client ([ADR 0024](0024-connector-catalog-and-accounts.md)), an administrator of this Wica gives one client for the whole suite, and every service in it waits until then.

## Consequences

Connecting the work tools of one vendor takes one sign-in.

A sign-in for a suite asks for more access at once, which the person sees on the vendor's consent page.

Adding a service to a suite asks the people already connected to sign in again, because their sign-in did not ask for its access.
