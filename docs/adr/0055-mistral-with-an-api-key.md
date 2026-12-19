# 0055. Wica offers Mistral with an API key

Status: enforced, 2026-12-19, by tests that hold that Mistral comes after xAI and before OpenCode Go and OpenRouter, and that Wica offers an API key for it and no sign-in. That no call spends the Vibe allowance follows from the key, and no check holds it.

## Context

Mistral is missing from the table of [ADR 0050](0050-models-through-the-sdk-multi-provider-adapter.md), which lists the providers Wica offers and the ways to connect to each one.

An API key lets a person spend in Wica a part of the Mistral plan they already pay for. The Pro and Team plans include two separate monthly allowances, one for the API and one for Vibe, Mistral's own assistant. [Mistral's documentation](https://docs.mistral.ai/admin/billing-usage/subscriptions) counts the usage made through products that are not Mistral's, such as third-party coding tools, in the API allowance.

The Vibe allowance stays out of Wica's reach, because Mistral's [commercial terms](https://legal.mistral.ai/terms/commercial-terms-of-service) forbid integrating Vibe into a product offered to third parties without Mistral's prior written authorization.

The same terms forbid buying, selling or transferring API keys from, to or with a third party, so Wica cannot sell keys or pass them from one customer of Mistral to another.

## Decision

### Wica offers Mistral only with an API key

A person, an organization or the instance connects Mistral with an API key from their own Mistral account. Wica offers no sign-in with a Mistral account, and never spends the Vibe allowance of a plan.

### Mistral comes after xAI and before the gateways

In the order of ADR 0050, Wica lists Mistral after xAI, the last provider that serves its own models. OpenCode Go and OpenRouter come after Mistral, because they are gateways, which serve the models of several companies.

## Consequences

A person with a Pro or Team plan uses in Wica the API allowance they already pay for. A person in Mistral's free mode has no API allowance, so they have to turn on pay-as-you-go and buy credits before they can use Mistral in Wica.

A person has to create a key, copy it into Wica and keep it safe, even when they already pay for a plan.
