# 0022. Each person, organization and instance brings its own model access

Status: accepted, 2026-12-08. Its sentence that offers a subscription sign-in for every provider that pi-ai offers, in the section "Everyone connects their own access to models", is replaced by [ADR 0045](0045-subscription-sign-in-only-where-the-provider-allows-it.md), where Wica offers a subscription sign-in only where the provider's terms allow a third-party application, and none to Anthropic subscriptions. Its section "The default model is optional" is replaced by [ADR 0065](0065-each-level-can-set-the-model-used-by-default.md), where the instance, an organization, a person and a Wicamarade each set a model used by default, and the nearest one wins.

## Context

Agents call models from many providers. People pay for these models in two ways: with an API key, or with a subscription that pi-ai signs in to through the provider's OAuth flow. Version 1.8 of pi-ai signs in to Claude Pro or Max, ChatGPT Plus or Pro, GitHub Copilot, Grok, Kimi Code and Meta's Muse, and offers no sign-in to a Gemini subscription. The terms of some providers forbid sharing a personal subscription, while others allow subscriptions for organizations.

Wica runs on a person's computer, on a server, and on Cloudflare, where a request lives only as long as its answer. The sign-in of some providers ends at a page on the person's computer, which a remote server cannot receive.

## Decision

### Everyone connects their own access to models

A person, an organization and the instance each connect their own access to models. That access is an API key or a subscription sign-in, for every provider that pi-ai offers. Each credential is a secret of its owner ([ADR 0013](0013-secrets.md)).

An agent's model calls use the access of the one who pays for the agent: the organization the agent spends for, otherwise the agent's person. The instance's access serves everyone, after their own.

### Wica checks a key before it saves it

When someone gives an API key, Wica makes one call to the provider with it, and saves the key only when the provider accepts it. A wrong key is then refused at once, while the person is still there to fix it, instead of failing later in an agent's work.

### A subscription signs in from Wica's server

The sign-in to a subscription runs where Wica runs: in its process on Node, and in a Durable Object on Cloudflare, which keeps the sign-in alive between the requests of the person who follows it. Wica offers only the methods that work on a remote server, which are a code the person pastes back after signing in, and a device code the person types on the provider's page.

### The interface asks people to check the provider's terms

Wherever someone connects access to models, at every level, the interface asks them to check that their use respects the provider's terms. Wica restricts no level itself, because the terms differ between providers and between their offers.

### The person picks the model in the composer

The person picks the model of a message among the models their access reaches, in the composer of [ADR 0026](0026-interface-structure.md).

### A test provider is always there

A provider named Test is always on, at every level and without any credential. It answers with replies written in advance, so the interface can be tried without a key and at no cost.

### The default model is optional

The operator may name a default model for the instance with `WICA_MODEL`, in every kind of deployment, and none requires it. When no access reaches a model, the Test provider answers.

## Consequences

A person with no access of their own and no instance access can still use Wica with the Test provider. A deployment starts with no model configured. Wica offers a subscription only when its sign-in has one of the two methods that work on a remote server.
