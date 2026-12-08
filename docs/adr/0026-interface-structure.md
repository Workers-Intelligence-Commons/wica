# 0026. The interface speaks to the person, groups settings by who acts, and has one composer

Status: accepted, 2026-12-08

## Context

The interface serves a person alone on their account, a member of a team, and the administrator of an instance. A rework of the interface lost features without anyone deciding to remove them.

## Decision

### One composer serves every message

One composer serves everywhere a person writes a message: a new conversation, a reply, and the edit of an earlier message ([ADR 0023](0023-conversations-with-or-without-agent.md)). It holds the choice of model and of reasoning level ([ADR 0022](0022-bring-your-own-model-access.md)).

### Settings are grouped by who acts

Settings are grouped by who they act for: the person's own account, each organization the person belongs to, shown according to their role in it ([ADR 0020](0020-authorization-with-fixed-roles.md)), and the instance, shown to its administrators only. A person in no organization sees only their account.

### Texts speak of what the person can do

The texts of the interface say what the person can do and what will happen. They never describe how Wica does it, such as its database, its sync or its adapters.

### Only a record removes a feature

A feature of the interface goes away only through a record that removes it. A rework of the interface keeps every feature it finds.

## Consequences

Before a rework of the interface, the list of its features is drawn from the code it replaces, and every feature on that list is in the result or in a record that removes it.
