# 0016. Authentication is a module of adapters, and Wica is its clients' OAuth server

Status: accepted, 2026-12-05. Its sentence on guests' loose threads is replaced by [ADR 0023](0023-conversations-with-or-without-agent.md), where a guest's conversations have no agent. Its section "Guests are part of every server" is replaced by [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), where a guest is a person without an account who goes through the one authorization port. Its rule that a sub-agent's rights are no wider than its parent's is replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md). Its section "Ways to sign in are adapters" is replaced by [ADR 0081](0081-one-way-in-at-a-time-and-accounts-that-belong-to-wica.md).

## Context

Wica serves people in a browser, on the command line, in the desktop application, in other people's applications and in MCP clients. It also serves machines and agents.

A company that hosts Wica signs its people in with its own directory.

Today Wica signs people in either with its own accounts, which use Better Auth with an email and a password, or with generic OIDC. The `WICA_AUTH` environment variable chooses between the two. The rest of the code sees only a `Principal`.

## Decision

### Ways to sign in are adapters

Authentication is a module whose port gives the rest of Wica a `Principal`, and each way to sign in is an adapter that the operator turns on. Wica's own accounts prove a person with a passkey, a link sent by email, or a password, as the person chooses. Wica also signs people in with Google, Microsoft, Apple, GitHub or any OIDC provider, as an OAuth client of that provider. For companies, SAML and LDAP sign people in from the company's directory. SCIM creates and removes members when that directory changes.

A person links a second way to sign in to their account only while signed in to it. Wica never links two accounts only because they share an email address.

### Wica is the OAuth 2.1 server of its own clients

Wica runs an OAuth 2.1 server for its own clients. The MCP specification requires OAuth 2.1 from a client that connects to an MCP server, and other tools connect to the Wica MCP ([ADR 0017](0017-protocols-at-the-edge.md)). The command line, the desktop application and other people's applications use the same OAuth 2.1 flow. The command line opens Wica in the browser and receives the answer at a local address on the machine. API keys remain for scripts.

### Other callers

The local server has no sign-in. Instead, it listens on the loopback address only. When the command line opens the interface in the browser, it puts a random token for that launch in the address, and Wica exchanges that token for a session cookie, as Jupyter does. In the desktop application, Wica runs inside the application's own process.

An agent acts under its own identity, on behalf of its person. The journal therefore names the person or the agent that did each action. An agent's rights are no wider than its person's, and a sub-agent's rights are no wider than its parent's.

A machine proves itself with its key pair ([ADR 0012](0012-environment-machines.md)), never with a person's token.

### Guests are part of every server

Guests are part of every server, with no setting and no condition, like the harness itself.

A guest has loose threads only, uses the instance's model, and has a daily count of messages.

## Consequences

A company adds its directory by turning on adapters, without changing the code. One sign-in flow serves every application through which a person uses Wica, MCP clients included.
