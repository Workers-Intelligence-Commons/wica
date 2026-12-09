# 0020. One authorization port decides every action, with fixed roles

Status: superseded by [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), which keeps its fixed roles, owner, admin, member and viewer.

## Context

Resources have an owner and a visibility ([ADR 0004](0004-ownership-and-visibility.md)), but nothing says what another member may do with a resource visible to their organization, and checks are spread across Wica.

## Decision

An authorization module answers one question through its port: may this principal do this action on this resource. Every route of the API, every tool given to an agent and every stream that opens asks it. The actions form a closed list, for example seeing an agent, talking to it, using its tools, using a machine, a Connector or a secret, setting quotas and administering.

Roles are fixed at first: owner, admin, member and viewer, each a set of actions, given to a member within an organization. An agent never has more rights than its person ([ADR 0016](0016-authentication.md)). Custom roles, or a relationship-based engine such as OpenFGA, can later be an adapter of the same port.

A setting of the instance names its first admins. Organizations are administered through routes of the API, and through SCIM for companies.

## Consequences

Who may do what is decided in one place, and a test can go through every path of Wica against it.
