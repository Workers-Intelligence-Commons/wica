# 0045. Wica offers a subscription sign-in only where the provider's terms allow a third-party application, and no longer signs in to Anthropic subscriptions

Status: enforced, 2026-12-16, by tests that hold that Anthropic offers no sign-in but the official instance's linked billing, that a sign-in of a way the deployment does not offer pays for no call, and that the migration that deletes the Anthropic subscription credentials does so on Postgres, SQLite and D1 while it keeps Anthropic API keys and the other sign-ins. It replaces the sentence of [ADR 0022](0022-bring-your-own-model-access.md) that offers a subscription sign-in for every provider that pi-ai offers. [ADR 0050](0050-models-through-the-sdk-multi-provider-adapter.md) applies this decision provider by provider, and lists the subscription sign-ins that Wica offers with the condition each one carries.

## Context

[ADR 0022](0022-bring-your-own-model-access.md) lets a person, an organization and the instance connect a subscription to models, for every provider that the pi-ai library can sign in to. For Anthropic, pi-ai signs in to Claude Pro or Max, and Wica keeps the token it receives as a secret of its owner.

Anthropic's terms forbid this. Its [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) page says that "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users", and that "developers may not collect, store, or intermediate Claude.ai credentials or session tokens". The same page asks products built on Claude to use an API key. A person who connects a Claude subscription to Wica therefore puts their Claude account at risk.

The terms of the other providers that pi-ai signs in to have not been read yet.

## Decision

### A subscription sign-in is offered only where the provider's terms allow a third-party application

Wica offers the sign-in to a provider's subscription only when that provider's terms let a third-party application sign in to it and use it. Before Wica offers a provider's sign-in, someone reads that provider's terms.

### Wica no longer signs in to Anthropic subscriptions

Wica offers no sign-in to a Claude subscription, and it deletes the Anthropic subscription credentials it holds. Anthropic stays reachable with an API key, which Wica checks before it saves it, as ADR 0022 says.

## Consequences

A person can no longer use the usage limits of a Claude subscription through Wica, and pays for Claude through Anthropic's API instead.

A person who had connected a Claude subscription loses that access, and has to connect an API key to keep using Claude.

Each provider whose sign-in Wica offers has to be checked against its terms, and checked again when those terms change.
