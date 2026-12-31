# 0015. Contributing to the commons exists only on the official instance

Status: accepted, 2026-12-05. Its contributor setting, its text for contributing and its mark on a conversation are replaced by [ADR 0078](0078-nobody-gives-a-conversation-to-the-commons-from-wica.md). The acceptance of the association's other texts stays. [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) replaces how the official instance is marked.

## Context

The association runs one official instance of Wica. On it, people can give their conversations to the commons under CC0, and the association builds anonymized data from them. A person who hosts a server already has its whole database, so contributing has no use there.

## Decision

A setting of Wica marks it as the official instance. Only the official instance shows the contributor setting, and the association's texts and licences.

Contributing is a mark on a conversation in Wica's database, and nothing more. Jobs of the association that run apart from Wica read the marked conversations and keep only anonymized information from them, such as the kind of use, the kinds of documents, and the models and tools used. Those jobs keep no personal information. The texts of the official instance promise this, and say where anyone can check the data and ask for an erasure.

With each consent, Wica keeps the version of the text that the person accepted, and it asks for consent again when that text changes.

## Consequences

A self-hosted instance has no contributor setting and no association texts. The anonymization and its guarantees live in the association's jobs and texts, not in Wica.
