# 0054. A secret goes through a machine only when the person whose machine it is may manage that secret

Status: enforced, 2026-12-17, by tests that hold that an organization's model server key goes through the machine of one of its admins and neither through that of a member nor through that of a viewer, that a person's own model server key goes through their own machine, for them and for their agent, that a person's Connector key goes through no other person's machine, even one shared with them, neither when the key is given nor when a Connector that holds one moves to that machine, that the machine of a person who stops managing the organization's secrets stops carrying its key at the next request, for a model server and for a Connector, that a change to a Connector that keeps its machine checks that machine again, and that the instance's model server key goes through the machine of one of its administrators and not through that of an organization's admin who does not administer the instance. The tests of the Connectors' sign-in through a machine hold that a person's own OAuth tokens go through their own machine. It replaces the rule of [ADR 0051](0051-a-secret-goes-through-a-machine-only-for-someone-who-may-use-it.md) on whose machine a secret may go through, and leaves the rest of that record in force.

## Context

Wica lets a person use a secret without showing it to them, but the person who controls a machine can read any secret that passes through it. Wica uses a secret only at the moment of a call, so the person for whom it calls never sees its value ([ADR 0013](0013-secrets.md)). A machine runs on a computer that its person controls, and a request it forwards passes through that computer with the secret in it. Yet ADR 0051 lets a secret go through the machine of anyone who may use that secret.

The right to use a secret is therefore too wide a condition, because Wica gives it to people who must not read the secret. A member of an organization may use the organization's secrets, and every person with an account on an instance may use the instance's secrets, so that each of them can call the models that the organization or the instance pays for. So under ADR 0051, an administrator of the instance could send the instance's key through the machine of any person who shares that machine with them, and that person could then read the key.

The right to manage a secret is narrower, and it belongs only to people who may already replace that secret. A person manages their own secrets, the admins and owners of an organization manage the organization's, and the administrators of the instance manage the instance's and every organization's ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)).

## Decision

Wica adds a secret to a request that a machine forwards only when the person who controls that machine may manage that secret, as the authorization of Wica decides. So a person's secret goes only through their own machine, an organization's secret only through the machine of one of its admins or owners or of an administrator of the instance, and the instance's secret only through the machine of one of its administrators.

Wica checks this when a model server or a Connector is set to go through a machine, at each change to it, and at each request, as ADR 0051 asks.

## Consequences

A member of an organization can no longer have the organization's key or token go through their own machine. Instead, the server goes through the machine of one of the organization's admins, or the member reaches it with a key of their own.

When a person stops managing a secret, for example when an admin of an organization becomes a member, their machine stops carrying that secret from the next request.

The person who controls the machine can still read the secret in the requests that pass through it, but that person is always someone who may already replace the secret.
