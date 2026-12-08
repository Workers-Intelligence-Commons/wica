# 0022. Each person, organization and instance brings its own model access

Status: accepted, 2026-12-08

## Context

Agents call models from many providers. People pay for these models in two ways: with an API key, or with a subscription such as Claude Pro or Max, ChatGPT, GitHub Copilot or Gemini, which pi-ai can sign in to through the provider's OAuth flow. The terms of some providers forbid sharing a personal subscription, while others allow subscriptions for organizations.

## Decision

### Everyone connects their own access to models

A person, an organization and the instance each connect their own access to models. That access is an API key or a subscription sign-in, for every provider that pi-ai offers. Each credential is a secret of its owner ([ADR 0013](0013-secrets.md)).

An agent's model calls use the access of the one who pays for the agent: the organization the agent spends for, otherwise the agent's person. The instance's access serves everyone, after their own.

### The interface asks people to check the provider's terms

Wherever someone connects access to models, at every level, the interface asks them to check that their use respects the provider's terms. The hub restricts no level itself, because the terms differ between providers and between their offers.

### The person picks the model in the composer

The person picks the model of a message among the models their access reaches, in the composer of [ADR 0026](0026-interface-structure.md).

### A test provider is always there

A provider named Test is always on, at every level and without any credential. It answers with replies written in advance, so the interface can be tried without a key and at no cost.

## Consequences

A person with no access of their own and no instance access can still use Wica with the Test provider.
