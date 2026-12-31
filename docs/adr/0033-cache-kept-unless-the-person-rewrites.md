# 0033. Wica keeps what the model already received, unless the person rewrites the conversation

Status: enforced, 2026-12-09, by tests that hold what a rewrite of the conversation keeps and what it drops: the note a rewrite leaves, the tools of the turns already run, the migrations that moved the stored units of a conversation, and the page drawn from a rewritten conversation; except the details of a reply behind a button, which the code follows and no check holds. It replaces the section "Editing or regenerating a message creates a branch" of [ADR 0023](0023-conversations-with-or-without-agent.md). Its section "A reply shows its reasoning folded and its details behind a button" is replaced by [ADR 0060](0060-a-conversation-shows-what-happened-in-the-order-it-happened.md). Its words that there are no branches and no versions, and the sentence that the interface shows only the new journal, are replaced by [ADR 0061](0061-a-rewrite-keeps-the-earlier-version-as-a-branch.md).

## Context

A model provider caches the start of a request it has already seen, so a conversation that only grows at its end pays the full price only for its new part. The start of a request holds the conversation's instructions, its tools and its earlier messages. Any change there makes the next call pay the full price again from that change to the end, so one more tool makes it pay for the whole conversation. The harness of WIC Agent SDK protects this cache by default, because its journal only grows at its end and a conversation in its `fixed` tool mode keeps the tools it was opened with.

The branches of ADR 0023 left the person without their agent. ADR 0023 made editing or regenerating a message create a branch, which is a new conversation without an agent. In practice, a person who regenerated a reply found themselves in another conversation, and their agent was missing there. Giving that branch an agent then made a second agent with the same name.

The tools fixed at the opening of an agent's conversation also kept new Connectors away from it. A Connector connected after an agent opened never reached that agent.

## Decision

### Nothing Wica does on its own changes what the model already received

Wica never changes the instructions, the tools or the earlier messages of an open conversation by itself. A Connector connected, a skill added or a new version of Wica therefore reaches an open conversation only through an action of the person. This keeps the default of the SDK, which protects the cache unless someone acts to break it. Compaction stays the one exception, because the harness itself replaces the start of a conversation with its summary when the conversation grows too long for the model.

### The person's actions rewrite the conversation in place

The person rewrites a conversation when they edit an earlier message, regenerate a reply, change the Connectors of its agent, or use a tool of the interface that changes its history. A rewrite breaks the cache once, which the person accepts by acting.

The rewritten conversation keeps its identifier, its agent and its title, so there are no branches and no versions. Under it, Wica opens a new conversation of the harness, which lists the tools again and holds the journal up to the rewritten point, then the message the model answers next. The earlier journal stays stored with the conversation, while the interface shows only the new one.

A rewrite cannot undo what tools already did, such as a page created in Notion or a file written on a machine. When the part that was cut holds tool calls that ran, Wica writes a note into the new journal that lists them. The model then knows what happened before the rewrite, and the person can ask it about that.

### Each agent has the Connectors the person chose

An agent uses the Connectors on its own list, and the person changes that list at any time. A change rewrites the agent's conversation at its next message, so the model receives the new tools from then on. A newly connected Connector goes to no existing agent until the person adds it to that agent's list.

### A reply shows its reasoning folded and its details behind a button

The interface shows the model's reasoning with each reply, folded until the person opens it. The details of a reply, which are its model, its reasoning level, its speed and its tokens, appear when the person presses a button on the reply, instead of under every reply.

## Consequences

Apart from compaction, a conversation costs the full price only on the call after a rewrite, a change of Connectors included.

Each conversation can hold several journals of the harness, of which only the last is shown and continued. Erasing the conversation erases them all. So the harness keeps journals that only grow at their end, and needs no change.
