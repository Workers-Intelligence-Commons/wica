# 0103. The voice has two parts, dictating and listening, each paid like a call to a model

Status: enforced, 2026-12-29, by the conformance suite of a provider of voices, by tests on one server and with each person's agents apart of who may dictate and listen, of what each call writes in the ledger and of a bank that has no room, and by a browser test with an invented recording. No real provider was called yet. [ADR 0106](0106-talking-out-loud-sends-what-is-said-at-each-silence.md) replaces the section "What is dictated is corrected before it is sent" while a person talks out loud with an agent.

## Context

For someone who has difficulty typing, dictating a message and hearing an answer are how Wica is used at all. Few providers have both, and what they charge is a minute of sound or a character of text, never a token.

## Decision

### A provider has one part, the other, or both

Writing down what a person says and saying a text are two parts of the port. A provider that has only one gives that one. A part that nobody pays for shows no button.

### The access is the one of the models

Each person, organization and instance brings its own access ([ADR 0022](0022-bring-your-own-model-access.md)), and the key they connected for the models of a provider is the one its voice uses. A subscription gives no voice. Whoever pays for a conversation's models pays for its voice, through the same bank when there is one ([ADR 0089](0089-a-bank-lends-credit-on-a-key-never-the-key.md)), and no other key takes its place.

### Its cost is known before the call leaves

A voice call writes its row like any other ([ADR 0088](0088-each-spending-is-a-row-and-a-limit-holds-for-one-key.md)), with the seconds or the characters it is counted in. The seconds are read from the recording itself, which has one form only, and never from who sends it. The characters are those Wica sends.

### Whoever may write in a conversation has its voice there

Both parts spend what a message spends, so both ask for the right to write there, for a guest as for anyone, and each call counts as a message of a guest's day. What is said aloud is only an answer that this conversation holds, named by its place, never a text that the caller sends.

### What is dictated is corrected before it is sent

The words go to the message field, and nothing leaves before the person sends it. The recording is kept nowhere: it is read once and forgotten.

### An agent has neither part

The bytes of a sound pass outside the services, as those of a file do ([ADR 0072](0072-files-live-in-a-store-of-their-own.md)). Speaking and hearing are how a person reaches Wica, and an agent already reads and writes the same words.

## Consequences

A long answer is said in several calls, one at a time, so that stopping also stops the spending.

A provider that changes its prices is counted at the old ones until Wica learns the new ones.
