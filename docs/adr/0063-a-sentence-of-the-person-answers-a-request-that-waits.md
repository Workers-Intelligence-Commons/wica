# 0063. A sentence of the person answers a request that waits

Status: superseded by [ADR 0096](0096-only-a-button-allows-a-call-and-the-four-answers-are-the-same-everywhere.md), by which no sentence allows a call. 2026-12-22. It replaces, in [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md), the words "which the agent can neither give nor report", for a call that the person answers in a sentence. [ADR 0074](0074-a-person-makes-an-agent-by-talking-with-it-before-it-exists.md) replaces what a sentence allows in one conversation, the one that makes a new agent, with a stricter rule.

## Context

A person who dictates often answers a request for permission by saying it, for example "yes, go ahead", instead of pressing a button. Until now that sentence waited behind the request, and nothing happened until the person pressed Allow or Refuse.

## Decision

### A sentence sent while a request waits answers it

When the person writes to their agent while one of its calls waits for their agreement, the call does not run, and the agent reads the sentence at once. Wica reads none of its words.

In a channel, the sentence answers the request of the agent it names, or else of the only agent whose request waits there, and that agent reads it. When several wait and the sentence names none, it goes to the host as any sentence does and answers no request, so the person names the one.

### The agent may then make that same call once

If the agent understands the sentence as agreement, it may make the same call again, with the same tool and the same input, and that call runs once without a new request. Any other call, or the same call a second time, asks again, and no sentence makes a lasting rule.

### Some calls still need the button

A call that Wica always asks about keeps waiting for the button, because a sentence understood wrongly cannot be undone there: erasing for good, making a secret, a permission change, and a command on a machine.

## Consequences

A person can answer every ordinary request by voice.

An agent that misreads a sentence can run a call once that the person did not mean to allow. The call is the one the person saw in the request, and the person can stop the agent.
