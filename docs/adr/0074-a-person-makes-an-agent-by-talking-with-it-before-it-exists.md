# 0074. A person makes an agent by talking with it before it exists

Status: enforced, 2026-12-26, by tests that hold that nothing is made before the person accepts, whatever the rules allow, that one conversation makes one agent at most, whatever is pressed twice, repeated or cut, that the person changes the name, the Connectors and the folder as they accept, by the button or by a sentence, and nothing else, that the conversation is in no list and no search, that it works for whom the agent will work for, and that the Test provider never answers it. A test in a browser plays a conversation up to the birth, at the width of a phone and of a computer, and by the keyboard alone. No check holds how a real model leads the conversation. It replaces, in [ADR 0035](0035-wica-writes-instructions-and-tools.md), the rule of what making an agent asks the person for, and adds to [ADR 0063](0063-a-sentence-of-the-person-answers-a-request-that-waits.md) what a sentence answers when the person had changed the call.

## Context

A person made an agent, which the interface calls a Wicamarade, by filling in a form with its name, who it works for and its Connectors ([ADR 0035](0035-wica-writes-instructions-and-tools.md)), and what it should know ([ADR 0066](0066-an-agent-can-be-made-with-a-context-which-it-reads-once-at-its-birth.md)). So they had to name it before they knew what it would be, and to guess what is worth telling it.

Setup already asks a person about their needs in a conversation, and makes agents with the tool that every agent has for it ([ADR 0068](0068-wica-itself-leads-setup-in-a-conversation.md)).

## Decision

### A new agent asks what it is for, then says who it would be

Making an agent opens a conversation with an agent that does not exist yet. It asks what the person would like it to do, one question at a time, and only what it needs to know that. It then says its name and what it will take care of, and asks whether that suits. The form stays one press away, and asks for what it asked for before.

### The conversation makes the agent with the tool that exists

The conversation has instructions of its own and nothing else of its own. It makes the agent by the same call as any agent would, within the same rights and limits, and hands over what it learned as the context the agent reads at its birth. The agent starts in a conversation of its own and does not receive this one.

### Nothing exists before the person accepts

In this conversation, the call that makes an agent always waits for the person, whatever the rules on tool calls allow. As they accept, the person may change the name, the Connectors and the folder, because these are theirs to choose and asking for a new proposal for each would cost them a sentence. A call says which of its fields the person may change so; no other field changes. A change it could not take is refused as the person answers, not once the call runs.

The person may also agree with a sentence. It is then about the call as they saw it, with their changes: that call goes once, and the call as it was before they changed it asks again.

One conversation makes one agent. The agent's identifier follows from the conversation, so an acceptance that arrives twice, or that is cut and taken up again, finds the agent already made. Once it is made, no model answers there any more.

### The conversation waits for the person, and shows nowhere else

A person has at most one unfinished conversation of this kind. Leaving it makes nothing, and asking for a new agent opens it where it was. It is in no list and no search, for the person as for their agents, and notifies nobody. A finished one goes when the next begins.

### Who the agent works for pays for the conversation

The conversation works for the person or the organization the agent will work for, and uses the models of whoever that is. The person can change it until they accept. Unlike in setup, a model that the instance offers may answer. The Test provider never does, because words written in advance cannot learn what a person wants. When no model can answer, the page says so, offers to connect one, and leads to the form.

### Its crab has no colour until it exists

The interface draws the agent to be as a crab of white paper. The crab that takes its colours when the person accepts is the one the agent keeps everywhere. This moment holds nothing back: the room can be used from its start.

## Consequences

A person makes an agent without knowing what an agent needs, and the first thing they do in Wica is what they do there every day: talk.

Making an agent now costs a few calls to a model, which the form does not. How good the questions and the name are depends on that model.

The rules on tool calls gain two notions that any service can use: a call that always asks in some conversations, and fields that the person may change as they agree.
