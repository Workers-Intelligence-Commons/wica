# 0057. An agent has many conversations, channels gather several agents, and there are no sub-agents

Status: enforced, 2026-12-30, by the conformance suite of the agents' store, by tests of the thread after a silence, of a channel, of the limit on exchanges between agents, of what an agent that makes another hands on and of what it may read, and by browser tests of a channel, of a silence and of the list a person arranges. One part is not yet followed: an agent has no way to show the person a button that opens another conversation. It replaces the section "Wica shows agents, each with one conversation" of [ADR 0014](0014-agents-only.md) and its rule that one agent handles one input at a time, the rule of [ADR 0023](0023-conversations-with-or-without-agent.md) that a conversation has one agent or none and an agent one conversation, and the rules on sub-agents and on the one conversation of an agent in [ADR 0007](0007-agents-timers-notifications.md), [ADR 0016](0016-authentication.md), [ADR 0027](0027-trash-and-account-deletion.md), [ADR 0034](0034-agent-names-unique-per-owner.md), [ADR 0035](0035-wica-writes-instructions-and-tools.md) and [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md). It also replaces what the default rules of [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) say of sub-agents, and limits which conversations that record lets an agent read. [ADR 0084](0084-a-person-answers-no-ask-or-yolo-and-only-a-person-widens-it.md) replaces its rule that the rules of an agent only make those of the person stricter. [ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md) replaces its rules that a channel has one person and that an agent works only with agents of the same owner. [ADR 0086](0086-in-a-channel-only-an-at-sign-wakes-an-agent.md) replaces the host of a channel and the rule that a name alone calls an agent.

## Context

A person works with several agents at once. For example, they keep one agent per software project, one that hands out work to these, and one for their personal papers. They want to talk to one agent alone, to hold a meeting with two of them, and to let two agents settle something between themselves.

Wica gives each agent one conversation with the person, so a meeting has no place. That one conversation also mixes every subject the agent deals with, so the model reads the other subjects each time it replies about one.

A sub-agent is an agent that another one starts for a task. It is a kind of its own, which is shown under its parent, ends with its task and never has more than its parent. This does not fit an agent that two others give work to, nor one made for a problem that lasts for months.

## Decision

### An agent has one conversation for each place where it talks

An agent has a direct conversation with its person, one with each agent it talks to, and one in each channel it belongs to. Each conversation holds only what was said there, so a subject does not weigh on the others. An agent keeps in its notes what it wants to find from all of them ([ADR 0058](0058-an-agent-keeps-notes-in-files.md)).

An agent handles one input at a time in each conversation, and it can work in several conversations at once. So the person can ask an agent where it stands while it works for another.

A timer wakes the agent in the conversation where it was set. Every other event, and a program outside Wica that talks to the agent, reaches its direct conversation with the person.

An agent can search and read the conversations it belongs to. It cannot read a conversation of other agents that it does not belong to, although its person can, which is an exception to [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md).

### After a silence, the next message begins a new conversation

The person sees one thread in each of these places, and that thread holds several conversations one after the other. When nothing has been said or done in a place for a set time, the agent falls asleep there. The next message, or the next timer, begins a new conversation in the same thread. The thread then shows a large separator with the date and the time, so the person sees that the agent no longer has in mind what came before.

The agent starts the new conversation with its general note. It knows that earlier conversations exist in the thread, and it can search and read them when it needs them. Conversations therefore stay short, and an old subject does not weigh on a new one.

An agent does not fall asleep while it works, or while a question or a request for permission waits for the person. Otherwise it would forget what it has just asked.

### A channel gathers the person and several agents

A channel is a conversation with a name, whose members are the person and one or more agents. A meeting, for example, is a channel. An agent that joins a channel can read what was said there before.

Each agent in a channel sees the messages of the others, but not their reasoning or the tools they used. An agent that a message names answers it. When a message names nobody, the host of the channel answers, which is one of its agents. The person can change the host. A conversation between two agents has a host too, which is the agent that began it, so someone answers when the person writes there without naming anyone.

Each agent in a channel keeps its own journal of it. When the person edits a message or regenerates a reply, Wica rewrites the journal of every agent in the channel from that point ([ADR 0033](0033-cache-kept-unless-the-person-rewrites.md)).

### Agents organize their conversations themselves

An agent can make a channel, and write to any other agent of the same owner, which is a person, an organization or the instance. It can also add agents of that owner to a channel it belongs to, or take them out. The default rules of Wica allow these tools, and a rule on tool calls can restrict them. The person can read every conversation between their agents and write in it.

An agent can also show the person a button that opens another conversation, for example to send them to the agent of a project.

### A message between agents gives no permission

An agent that receives a message from another one acts with its own permissions, and the rules on tool calls apply to it as usual. The message names the agent that sent it, and it never counts as an answer of the person.

### Every agent is of the same kind

There are no sub-agents. An agent that another one makes has its own notes and conversations, and the person sees it among their agents. Its name follows the rule of [ADR 0034](0034-agent-names-unique-per-owner.md), and Wica writes its instructions ([ADR 0035](0035-wica-writes-instructions-and-tools.md)), as for any agent. The default rules allow an agent to make another one.

The new agent starts with the permissions of the agent that made it, or with fewer when its maker gives it fewer. These permissions are the resources given to it and the rules on its tool calls. From then on they are its own, so the person can give it more, and what its maker loses or gains changes nothing for it. What the new agent spends counts in the budget of its maker, until the person gives it a budget of its own. An agent therefore cannot escape its budget by making others.

Erasing an agent erases its notes and its direct conversation with the person. It leaves the agents it made and the conversations it had with others, and another agent becomes the host where it was one.

An agent made for one task reports to whoever gave it the task. It is then put away, which pauses it and hides it. The default rules let the agent that made it put it away, and the person can do so too.

### Folders, favorites and hiding only change what the person sees

The person arranges agents and channels in folders, and keeps favorites at the top. Neither changes a permission.

The person can hide an agent, a channel or a whole folder. What is hidden goes on working and sends no notification, so hiding is one of the settings with which the person decides which notifications pass ([ADR 0014](0014-agents-only.md)). When something hidden waits for the person, the list shows only a count.

Pausing is a separate action. A paused agent does not wake up, and what it receives waits until it is resumed.

### Agents that talk to each other stop at a limit

An agent that receives a message from another agent may choose not to answer it, and the exchange then ends without a word from the person. An exchange between agents stops after a set number of replies without a word from the person, and Wica asks the person whether it goes on. No agent can answer that question for them. Without this limit, two agents could answer each other without end, and each reply can cost money. The budgets still apply.

## Consequences

An agent reads less in each conversation, so each reply costs less. In return, it can miss something said elsewhere that it neither noted nor thought to look for.

An agent can ask another one for something that its own rules deny. The person therefore sets a rule that must hold for all their agents at their own level, which the rules of an agent can only make stricter.

A task that an agent gives to a helper now leaves an agent behind, so the list stays short only when helpers are put away.

Sub-agents made before this record become agents like the others, and those that finished their task are put away. When two of them share a name, Wica adds a number to one, because two agents of one owner never share a name.

A channel has only one person. Bringing several people into one needs a record of its own, because their agents would then act under different rights in the same conversation.
