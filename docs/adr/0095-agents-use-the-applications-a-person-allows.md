# 0095. Agents use the applications of a computer only as far as its person allows

Status: enforced, 2026-12-29, by tests that hold the limits given for each position, that no is the first position, that it stops what runs, and that nothing is reported to the maker of the driver. A trial with real programs holds the limits on Linux, and `ready` does not run it. On macOS and Windows nothing was tried. It adds a kind of tool to [ADR 0052](0052-a-machine-has-few-actions-and-every-use-composes-them.md).

## Context

Much of what a person does on a computer is in applications that have no other way in than their windows. A program that reads and presses in windows, called a driver here, lets an agent use them.

Whoever drives a desktop has everything that is open on it: a browser that is signed in, a mail, the window where the person answers their agents. No list of commands describes that.

## Decision

### One setting with three positions, and no at first

An agent uses no application, only those the person named, or all of them without asking. The setting is in the application, where no agent and no page of a Wica changes it.

### The driver itself holds the limits

Wica gives the driver what it may reach before it starts, and the driver refuses the rest. The mode of the driver that limits nothing is never used.

### The windows of Wica are out of reach

In every position, an agent neither reads nor presses in the windows of the application, since the person answers their agents there.

### No stops what runs

Going back to no ends the driver at once, and not only what comes next.

### The driver tells nothing to anyone

It reports nothing to its maker, and receives from Wica only the variables it needs. It takes no part whose licence would reach Wica's own terms.

### The application brings the driver, at one version

It carries the exact version that was tried, checked against its published sums. The command line carries none.

## Consequences

With all applications, an agent can do in the person's browser what the person can do there, on a Wica included. The setting says so in its own words.

A system that asks its person before a program may press in other windows still asks.
