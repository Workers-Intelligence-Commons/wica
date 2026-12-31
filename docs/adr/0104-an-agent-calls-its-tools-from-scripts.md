# 0104. An agent calls its tools from scripts, unless told otherwise

Status: enforced, 2026-12-30, by tests that a new conversation opens this way, that a call made by a script waits for the person, is asked by whoever asked for the script and hides what its tool declares secret, and that the interface shows each of these calls as a step. No check compares how well a model works this way with how well it works when it calls each tool itself, and none runs it on Cloudflare itself.

## Context

A conversation used to open with the list of all its tools, which the model reads again at each call and which could not change while the conversation was open ([ADR 0033](0033-cache-kept-unless-the-person-rewrites.md)). Each tool also took a response of the model, even when the next one only needed what the last one gave. The harness has a mode where the model sees two tools, one that lists the functions it has and one that runs a script which calls them.

## Decision

### A new conversation calls its tools from scripts

Every platform gives the harness an engine for these scripts, and a new conversation uses it unless whoever makes it asks for another way. A platform without an engine opens its conversations with their tools listed.

The conversation in which a person makes a new agent by talking keeps its tools listed: it has two, and the person answers their calls in words ([ADR 0074](0074-a-person-makes-an-agent-by-talking-with-it-before-it-exists.md)).

### An open conversation keeps the way it was opened with

Wica changes no conversation by itself, as ADR 0033 says, so those opened before keep their tools listed.

### A call made by a script is a call like any other

It has its own permission, question, result and place in the journal. It is asked by whoever asked for the script ([ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md)), and the interface shows it as a step of its own. Nothing is allowed for the script as a whole.

### What a tool declares secret is hidden in the script too

A value a script writes itself in a field that a tool declares secret is hidden where the script shows, as it is in the call ([ADR 0060](0060-a-conversation-shows-what-happened-in-the-order-it-happened.md)). Wica knows these fields from the description of the tool that the conversation holds, so a tool the agent never had described hides nothing but the secrets Wica stores.

## Consequences

The model reads a short list of tools whatever the agent has, and a tool added to an agent is there at its next call. A script that waits starts again from its first line with the results it had, so a long one is computed several times. A model that writes poor code works less well this way.
