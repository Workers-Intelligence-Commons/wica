# 0060. A conversation shows what happened in the order it happened, and folds only what the person is not reading

Status: enforced, 2026-12-30, by tests of what hides the secrets Wica knows wherever a call is read, by tests of a stopped reply, and by browser tests that follow a turn while it happens, once it is answered, after a reload, with the keyboard alone, and with a request that waits in it. It replaces the section "A reply shows its reasoning folded and its details behind a button" of [ADR 0033](0033-cache-kept-unless-the-person-rewrites.md). It adds to [ADR 0013](0013-secrets.md) a value that a call shows, and the request for permission where the person may see it.

## Context

Until now, the interface of Wica gathered what a Wicamarade did under its last reply: one icon per kind of tool, its reasoning behind another icon, and one line that said what it was doing while it worked. Wicamarade is the name of an agent in the interface. The person lost the order of what happened, could not tell what the Wicamarade said while it worked from its answer, and had to guess what each icon held. Before this record, [ADR 0033](0033-cache-kept-unless-the-person-rewrites.md) kept the reasoning folded until the person opened it.

The steps of a turn are stored in the order they happened ([ADR 0011](0011-log-based-sync.md)), so every window and every device can show the same thing.

What a tool call sends and receives can hold a secret, for example a token in what a service answered. [ADR 0013](0013-secrets.md) keeps the secrets that Wica stores away from every browser, but says nothing of a value that only passes through a call.

When the person stops a reply, its text stays only in the browser where it was written, and the Wicamarade no longer knows what it had begun.

## Decision

### A turn shows the message, the work, then the answer

The work of a turn holds every step in the order it happened: what the Wicamarade thought, what it said along the way, the tools it called, and the questions it asked. The answer is the last thing it says. A turn with no step shows only the message and the answer.

Once the answer comes, the work folds into one line that says how long the Wicamarade worked and what it did. A failure shows on that line. The person opens the work, then each thought or each call down to what was sent and received, in words the person can read, with the exact text one level deeper.

### The person sees the work while it happens, and nothing they read moves away

While the Wicamarade works, its steps appear one by one, and its thought is written in front of the person. What the person opened, or is reading, stays as it is when the answer comes. Everything else folds.

A question or a request for permission that waits for the person is never folded, and from anywhere in the conversation one press leads to it.

### The crab says what the Wicamarade is doing

Each Wicamarade's crab takes the state of what it does at that moment, such as working, thinking, reading, waiting for the person, done or failed, and keeps its own look in every state. It shows the same state everywhere it appears at once. At the smallest sizes, a mark beside the crab keeps the states apart.

### Wica's server hides secrets from what a call shows

Wica's server hides, in what a call sent or received, the values it knows to be secrets: the secrets it stores, wherever they appear, and the fields that a tool declares secret. It guesses nothing from the text, because a rule that guesses needs lists of words and shapes that someone must keep up, and it still misses every form that nobody listed. Every place that shows a call uses this rule. A browser never receives such a value, except in a request for permission, where the person can ask to see it, because they must be able to see everything they allow. A secret that Wica does not hold, such as a password that an agent writes in a command or a token that a service returns, passes as it was written. The rule covers only what a call sent or received. A value that a Wicamarade repeats in what it writes, such as its reply, its reasoning or a summary of the conversation, reaches every reader of the conversation as it was written. Hiding it there would mean changing the words of the Wicamarade, and a value hidden in a call can also be an ordinary word in its text.

### A stopped reply stays in the conversation

When the person stops a reply, what the Wicamarade had written and thought so far stays in the conversation, on every device. The Wicamarade receives it as the start of a reply that was stopped, so it knows where it stopped when the person asks it to go on.

## Consequences

The person reads what happened without opening anything, and opens only what they want to check. A conversation is longer on the screen, so the folding has to keep it short where nothing is being read.

What the Wicamarade had written before a stop now costs a little in every later message, because the model reads it again.

Keeping a stopped reply needs a change in the WIC Agent SDK, because its harness does not keep what a stopped call had produced.
