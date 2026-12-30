# 0065. Each level can set the model used by default, and the nearest one wins

Status: enforced, 2026-12-30, by tests that go through the levels in order, for the Wicamarades of a person and of an organization, with and without access to a model, that hold who may set each level, and that a Wicamarade another one makes takes the model of its maker, and by a browser test of the person's own. It replaces the section "The default model is optional" of [ADR 0022](0022-bring-your-own-model-access.md). For the conversation of setup, [ADR 0068](0068-wica-itself-leads-setup-in-a-conversation.md) replaces the order that ends with the instance's model and the Test provider. [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces who sets the default model of the instance, which is its administrators.

## Context

Only the instance could name a model used by default. A Wicamarade without a model of its own, such as one that another Wicamarade made, used the Test provider even when the person had connected a provider. Two such Wicamarades talking to each other answered each other until the limit on replies stopped them, because the Test provider always answers, and each reply of the other one cost money.

## Decision

The instance, an organization, a person and a Wicamarade can each set a model used by default, with its thinking level. Whoever runs the server sets the instance's, the administrators of an organization set the organization's, and a person sets their own. A conversation uses the model of its Wicamarade. Without one, it uses the person's model for a Wicamarade of the person, or the organization's for a Wicamarade of an organization, then the instance's. The person sets a Wicamarade's model by choosing one in the composer. A Wicamarade that another Wicamarade makes takes the model of its maker.

When no level sets a model, Wica uses a model that the access of whoever pays for the conversation reaches. The Test provider answers only when no access reaches a model.

## Consequences

A Wicamarade answers with a paid model as soon as one is reachable, so a person tries the Test provider only by choosing it in the composer or by having no access.

Changing the model of a level changes every Wicamarade under it that has no model of its own.
