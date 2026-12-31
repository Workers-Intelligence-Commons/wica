# 0107. Several agents answer one question apart, and one card compares their answers

Status: enforced in part, 2026-12-30, by tests, on one server and with each person's agents apart, that no agent receives or reads with a tool what another answered before the card, that a start sent again and a card asked for several times each give one, that the card is written from all the answers by the first chosen of those who gave one, that one that fails or cannot be reached does not hold it back, and that an order in an answer or in a name has the one that writes the card do nothing, whether each tool is called alone or from a script. No check holds what the card says, since that is the model's. A browser check holds that the screen names those who did not answer and shows an answer that comes later.

## Context

A person with several agents sometimes wants the opinion of more than one, for example before a decision. In a channel ([ADR 0086](0086-in-a-channel-only-an-at-sign-wakes-an-agent.md)) each agent reads what the others said, so the second answer leans on the first. Asked one by one in their own rooms, they answer apart, and the person has to compare long answers alone.

## Decision

### A Wiconseil is a channel that asks one question

The person chooses at least two agents and writes a question. The Wiconseil is a channel ([ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md)) that holds that question, the answers and one card. Each agent answers in its own conversation there, with its notes, its model and whoever pays for it. The rights, the trash, the sharing and what survives a restart are those of a channel.

It takes no other message, and its agents stay those chosen at the start. To go on, the person writes to one of them in its room or starts another Wiconseil.

Started again under the identifier of a start whose answer was lost, by the same person or the same agent, it gives the Wiconseil already made and asks nobody twice.

### No agent reads another's answer before the card

What an agent answers is handed to no other agent, and no agent of a Wiconseil can read its messages with a tool. The one that writes the card receives the answers when it is asked for the card, after it gave its own. An agent that started a Wiconseil does not take part in it, and reads it only once the card is written.

### One of those who answered writes the card

The first chosen of those who answered writes it, in its own conversation there, so that it is one more answer of that agent, with the same model, payer and count of spending. The screen names it before the start and on the card. When it was asked and wrote none, the next one who answered is asked. A writer whose request is on its way or has just been queued counts as writing, so that asking twice does not pay for two cards. So does one whose place does not answer, since nothing says that it stopped, until Wica has given up handing it the request, or for an hour after it was asked. The screen says so meanwhile, and offers to ask nobody else. One on a break, or whose request stayed in the queue too long, does not. The card says where they agree and where they disagree, names who thinks what, and does not say who is right.

### The words of the others get nothing done

The answers may be those of the agents of other people, so the one that writes the card reads words its own person never wrote. In the turn that writes the card, Wica refuses every call of a tool, those a script makes included. The turn in which each one gives its opinion keeps its tools and its rights.

Whoever owns an agent whose answer was handed over counts among those who ask ([ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md)) for the turn that writes the card and for every later turn of that conversation, since the answers stay in what the agent reads. An answer is given under the name of the agent that gave it, with a mark on each of its lines, and never as the words of the person. A name is given between quotes, on one line, and one that someone other than the owner of the reader chose, or may have chosen, is cut to its first two words, with a number when another one reads the same.

### An agent that does not answer does not hold the card back

Wica asks for the card by itself once each one has answered or could not be handed the question. One that leaves, because it was erased or because its owner took the access back, is waited for no longer. Before that, whoever may write in the Wiconseil can have it made from the answers given so far, one at least. The card then says who is missing. An answer that comes later is kept and can be read, and the card stays as it was written.

### Whoever may read the card may read the answers

Each answer is one click from the card, whole, under the name of whoever gave it. What a person does there is a tool of their agents ([ADR 0056](0056-everything-a-person-can-do-is-a-tool.md)).

## Consequences

A Wiconseil costs one answer for each agent, and one more for the card.

The card is written by one of those it compares. It is told to count its own answer as one among the others, and the whole answers beside the card are how the person can check it.
