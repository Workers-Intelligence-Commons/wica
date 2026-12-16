# 0051. A secret goes through a machine only in a request to a destination the machine allows, and only through a machine whose person may already use that secret

Status: enforced, 2026-12-16, by tests that hold that an organization's model server key is not sent through the machine of a member who may not use the organization's secrets and goes through the machine of a member who may, that a person's own key goes through their own machine for them and for their agent, that a person's Connector key is not sent through another person's machine, even one shared with them, neither when the key is given nor when a Connector that holds one moves to that machine, that a person who loses the right to a secret stops carrying it at the next request, for a model server and for a Connector, and that a change to a Connector that keeps its machine checks that machine again. The tests of the Connectors' sign-in through a machine hold that a person's own OAuth tokens go through their own machine. That the secret goes only to the destinations the machine allows rests on the checks of ADR 0047, and that Wica never hands a secret to a machine to keep is held by no check. It replaces the sentence of [ADR 0013](0013-secrets.md) that says Wica never sends a secret to a machine.

## Context

ADR 0013 kept secrets away from machines, because Wica uses a secret without showing it to anyone. Sending a secret to a machine would show it, since a machine runs on a computer that a person controls, and that person can read whatever passes through it.

A secret now has a reason to go through a machine, because a machine forwards HTTP requests for Wica to servers that only its computer reaches ([ADR 0047](0047-machines-forward-http-requests.md)). A model server reached through a machine may ask for a key ([ADR 0049](0049-model-servers-reached-directly-or-through-a-machine.md)), and a Connector reached through a machine may ask for a token. Wica adds that key or token to the request, so the secret goes through the machine with it.

The risk depends on whose machine it is. A person who sends their own key through their own machine shows it to nobody else. But a member who could send an organization's key through a machine of theirs could read a key that they may not otherwise use.

## Decision

### A secret goes only through a machine whose person may already use it

Wica adds a secret to a request that a machine forwards, but only when the person who controls that machine may already use that secret, as the authorization of Wica decides ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)). For example, a person's private secret goes only through a machine of that person, and an organization's secret goes only through a machine of a member who may use the organization's secrets.

Wica checks this when a model server or a Connector is set to go through a machine, and again at each request, because a person may lose the right to a secret after the machine was chosen. Wica also checks the machine again at each change to a model server or a Connector, even when the machine stays the same.

### A secret goes only in a request to a destination the machine allows

The secret goes inside a request that the machine forwards to a destination the machine allows, under the rules of ADR 0047. So Wica never hands a secret to a machine for the machine to keep or to use on its own.

## Consequences

A person can reach their own model server or Connector through their own machine with the key or token it asks for. An organization can do the same through the machine of a member who may use its secrets.

The person who controls the machine can read the secret in the requests that pass through it, although Wica otherwise shows the value of a secret to no person. That person may already use the secret, so the machine shows its value only to someone whom Wica already lets use it.

When a person loses the right to a secret, their machine no longer carries it from the next request, without anyone changing the model server or the Connector. A value that person read before stays known to them.
