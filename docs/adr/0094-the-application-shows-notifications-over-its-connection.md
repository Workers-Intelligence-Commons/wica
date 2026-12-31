# 0094. The application shows notifications over the connection of its computer, by the rules of browsers

Status: enforced, 2026-12-29, by the conformance suite of the channels and by the tests of the agents, which hold that a computer receives only the notifications of its owner. That a desktop shows them and takes them back was tried on Linux alone. It adds a channel to [ADR 0077](0077-what-makes-a-story-notifies-until-it-is-seen.md).

## Context

Browsers receive notifications through the push service of their maker. An application has no such service, and a local Wica cannot count on one.

The application keeps its computer connected to its Wica as one of the person's machines ([ADR 0012](0012-environment-machines.md)), whether or not a window is open.

## Decision

### The computer is a device, like a browser

It stands among the person's devices, by name. They turn it off, remove it and try it as they do a browser. It shows who needs them and never what was said, gathers the notifications of an agent in one, and drops what was seen elsewhere. When the person is in front of Wica on that computer, nothing shows.

### They come over the connection of the machine

Wica sends them only to a machine that belongs to the person. An agent cannot send one this way, nor see that the machine can show them.

### The application adds its computer by itself, once

Whoever keeps an application beside their clock expects it to tell them. It asks nothing, unlike a browser. Once the person removed the computer, only they add it again.

### What came while the computer was away is said once

When the connection comes back, the application drops what no longer waits. It says in one notification that something waits, without what, and never says the same thing twice.

### The application trusts no Wica for them

A message that is not a notification, or whose press would lead out of that Wica, shows nothing.

## Consequences

A notification needs no service of another company.

A computer that sleeps shows nothing until it wakes, and then says less than a browser would.
