# 0068. Wica itself leads setup, in a conversation

Status: not yet followed, 2026-12-23. For the conversation of setup, it replaces the order of [ADR 0065](0065-each-level-can-set-the-model-used-by-default.md) that ends with the instance's model and the Test provider, and the rule of [ADR 0023](0023-conversations-with-or-without-agent.md) that a person's agents can search a conversation without an agent.

## Context

A person who arrives in Wica does not know which Wicamarades would help them, and a form cannot find out. Someone who asks about their life can. Setup also needs a model, which someone has to pay for, and what a person says there is personal.

## Decision

Setup is one conversation with Wica itself. Wica learns how the person lives, proposes Wicamarades and services, and makes only what the person accepts.

A model of the person's own answers this conversation. Without one, a model that an organization of the person pays for answers it. The instance never lends its model, and the Test provider never answers.

When an organization pays, the Wicamarades made in setup belong to that organization, because a person's own Wicamarade cannot use the organization's model.

The conversation of setup is in no list and no search. The person opens it again from the settings.

## Consequences

A person without a model connects one first, or skips setup. Wicamarades that an organization pays for stay with it, even those that help with the person's own life.
