# 0028. Settings hold secrets inside Models and Connectors, and count usage limits in US dollars

Status: accepted, 2026-12-08. [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces the section "The administrators' group is named This Wica". [ADR 0088](0088-each-spending-is-a-row-and-a-limit-holds-for-one-key.md) replaces what the Context says a call costs: a subscription and an unknown price are no amount.

## Context

[ADR 0026](0026-interface-structure.md) groups the settings by who acts: the person's own account, each of their organizations, and the instance for its administrators. The interface of the branch rework also has a section named Secrets, where a person, an organization's admins and the instance's administrators write a value under a name. The only uses of these values are the keys of model providers ([ADR 0022](0022-bring-your-own-model-access.md)) and the credentials of Connectors ([ADR 0024](0024-connector-catalog-and-accounts.md)), which the sections Models and Connectors already manage.

Usage limits are caps on amounts ([ADR 0005](0005-hierarchical-quotas.md)), and Wica counts the cost of a model call at the provider's prices.

## Decision

### The Secrets section is removed

The settings have no Secrets section. A person gives a key where it is used, so a model key goes in Models, and a Connector's key or sign-in in Connectors. The client of a service that needs a registered OAuth client is given in the Connectors of the instance. Secrets stay as [ADR 0013](0013-secrets.md) decides, and only the section that wrote them by name goes away.

### The administrators' group is named This Wica

The group of settings that acts for the instance is named "This Wica", and only the administrators of the instance see it.

### A person sees what is shared with them next to their own

A person's own Skills and Connectors also list the skills and Connectors their organizations and this Wica share with them, each marked "From <organization>" or "From this Wica". The person then sees in one place what their agents can use.

### Usage limits are amounts in US dollars per month

A usage limit is an amount in US dollars per month, or a share of the level above it.

## Consequences

A key is always given next to what uses it, so nobody needs to know the name under which Wica keeps it.
