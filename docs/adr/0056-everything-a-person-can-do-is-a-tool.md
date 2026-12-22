# 0056. Everything a person can do in Wica is a tool that their agents can use, and an agent only proposes a change of permission

Status: enforced, 2026-12-19, by a walk of every route, which fails when one neither reaches a service nor is listed with the reason it has none, by a walk of every service, which refuses everything and checks that each one then refuses and changes nothing, and by tests that hold that no agent changes a permission even under a rule that allows everything, that a proposal is accepted only in Wica's interface and within what its person may change, that the sentence of a proposal says every field of the change and shows a name as a name, that a temporary change of any kind ends by itself, leaves what it covers as it was and never leaves an organization without an owner or Wica without an administrator, that a call that arrives twice acts once while a rewritten conversation makes new calls, that a message says who sent it, for the rules as for the reader, that an editor answers only in the conversation open in it and never what always asks the person or administers, that a secret the person gave comes back in no answer, stored call or log even when another server repeats it, that an agent given no machine acts on none, and that every service an agent can call has words for the person. A dependency rule keeps the ways in from reaching what stores or limits. A test in a browser plays connecting a service, changing the theme, accepting an API key that only the person sees, answering and connecting a program, reading whose a new thing would be and who sent a message, and the end dates in Settings. No check holds that a new setting is kept on the server rather than in the browser, nor that a program which names its calls in no way is recognized when it calls again: the Wica MCP gives it a way to name them, which it may leave out. Other tests hold that an agent or a program gives what it makes no more than it has itself, for each kind of permission and limit, that what concerns other people is decided from the rights a service really asks for, that every service which erases something outside the trash always asks the person, that every read route answers an API key, and that a database from before this record keeps what its programs, gifts and waiting requests had, on every store. On the computer of a local Wica, tests run real commands and a Local server that try to reach its files by their names, through links, through other processes, through sockets and services of the person, and through the files of a browser, and hold that none succeeds while ordinary work goes on. They need a computer that can keep a command away, and are skipped on another. Tests on every computer hold that the person is otherwise asked before every command, every start of a Local server and every use of a tool an attached program lends, with the reason and no lasting answer. No check holds that a command cannot have the files reached from outside that computer's protection, such as through a remote login to the same computer with the person's own keys, through a service that asks nobody who they are, or through a file of an exposed folder that the person runs later. It replaces the rule of [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md) that an agent places nothing, and leaves the rest of that record in force. What its default rules say of sub-agents is replaced by [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md), and what they say of an agent's memory by [ADR 0058](0058-an-agent-keeps-notes-in-files.md). These two records also limit the conversations and the notes of other agents that an agent can read. It also replaces, for a secret that Wica makes, the rule of [ADR 0013](0013-secrets.md) that no browser receives the value of a secret. On the computer of a local Wica, it also replaces the rule of [ADR 0012](0012-environment-machines.md) that a sandbox is optional, and limits the lasting answer of [ADR 0048](0048-machine-asks-about-what-its-settings-do-not-decide.md); the same tests hold both. Its words that the agent can neither give nor report the person's answer are replaced, for a call the person answers in a sentence, by [ADR 0063](0063-a-sentence-of-the-person-answers-a-request-that-waits.md).

## Context

A person does things in Wica's interface that their agents cannot do for them, such as connecting their calendar, making a new agent or changing a setting. An agent has tools for its own conversation, its memory, its timers and its sub-agents, and it can save a skill, but it has no tool for these actions. So a person who tells an agent "connect my calendar" still has to find the right page and fill in a form. That work is hard for a person who dictates because typing and clicking are difficult for them.

The code that answers the interface holds rules about what a person can do. A Connector, for example, is a remote MCP server that a person connects, such as Notion ([ADR 0017](0017-protocols-at-the-edge.md)), and the code that receives a new one also checks its name, its address and who may add it. Tools written for agents beside that code would hold a second copy of these rules, and the two copies could end up disagreeing.

Earlier decisions already protect a person whose agent acts for them. Rules on tool calls allow a call, ask the person first or deny it ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)), and the person decides when no rule answers. No model receives the value of a secret ([ADR 0013](0013-secrets.md)).

The rules on tool calls protect the person only when Wica runs the agent itself. The part of Wica that runs the agent checks these rules, waits for the person's answer and keeps it in the conversation, and the tool is never told that the person agreed. So if an agent that runs outside Wica called the same tool, Wica would have only the agent's word that its person agreed.

## Decision

### What a signed-in person can do, their agents can do at the same moment

Everything a signed-in person can do in Wica at a given moment is a tool that their agents can use at that same moment, except to change a permission or to answer a request for one. For example, a person names an agent when they make it, so an agent that makes another agent names it too, and it would do so even if a name could never change afterwards.

What only changes the display of a page has no tool, such as opening a panel or scrolling, because Wica keeps nothing of it. A setting that the person chose has a tool, the choice of a dark theme included. Wica therefore keeps every setting of a person on the server, where a tool can reach it, and none in the browser alone.

Creating an account, signing in and signing out stay outside this rule.

Something new that a person can do under this rule comes with its tool in the same change.

### A service does the work, and every way in only calls it

Each action is done by a service, which is a part of Wica's own code. The service is the one place that holds what the action takes, the right it requires, what it does, what it gives back and the ways it can fail. The interface, the agents and the Wica MCP each reach the service through an entry of their own. The Wica MCP is the server through which other programs drive a person's agents ([ADR 0017](0017-protocols-at-the-edge.md)). An entry turns a request into a call of the service and the result into an answer, and it adds no rule of its own.

An agent that runs on Wica's server calls the service directly, without a network request. A program that runs elsewhere reaches the same service through a request. The service treats both calls alike, because the way a call arrives changes nothing in what it checks or does.

The Wica MCP keeps the tools that ADR 0017 gives it until a later record opens others. Opening one adds a tool to the Wica MCP and leaves the service as it is.

### The service checks each call itself and never takes the agent's word for who calls or what the person agreed to

A service learns from the connection, or from the code of Wica that calls it, for which person the call is made, and by which agent when an agent makes it. It never reads them from what the agent wrote. A program that calls from outside Wica counts as an agent of the person who connected it, so the rules on tool calls apply to it too.

An editor that the person connects through Wica's command line is different, because the person sits in front of it ([ADR 0017](0017-protocols-at-the-edge.md)). They can allow or refuse one call there, as in Wica's interface. A lasting permission still changes only in Wica's interface.

When a person connects a program through the Wica MCP, Wica asks them once whether that program may send messages to their agents and set timers without asking each time. Their answer becomes a rule on tool calls for that program and these two actions only, which they can change later.

The service checks the permission of every call, a direct call included. When the person has to agree to a call of their agent, Wica asks them itself and keeps their answer, which the agent can neither give nor report. The answer holds for that one call and for what the call would do. A call that asks for something else needs a new answer.

A call that arrives twice acts once, because a program that loses its connection may send its call again. Each call carries an identifier, and a call that arrives again under the same identifier receives the result of the first.

A service can answer that it waits for the person, for example for an agreement, a sign-in to a Connector or a secret. The agent then receives the result once the person has answered.

### An agent uses these tools under the permissions of any other tool

A tool of Wica called by an agent goes through the same authorization and the same rules on tool calls as a tool of a Connector. The agent acts with the rights of its person, narrowed by what the person gave it, so it can do nothing that its person may not do. Sharing a resource, or giving it to an organization or to the instance, follows this rule too, so an agent can share what its person may share.

Wica ships default rules that allow the tools of Wica that only read, those an agent has for its own conversation, its memory, its timers and its sub-agents, and those that notify the person or ask them a question. The person decides on the others until a rule answers for them.

Deleting the account, erasing something for good, rewriting a conversation and accepting a legal text always need the person, whatever the rules say. An agent can prepare such an action, and it happens only when the person approves it. Deleting the account still needs a recent sign-in ([ADR 0027](0027-trash-and-account-deletion.md)).

### An agent proposes a change of permission, and only the person makes it

No agent changes a permission, whatever the rules say. A permission is a rule on tool calls, a resource given to an agent, a role given to a person, or an access given to a program, such as an API key. Without this limit, an agent could allow itself what its person wanted to be asked about.

An agent that makes another agent gives it at most what it has itself. Anything more is a change of permission, so the agent proposes it.

An agent has a tool to propose such a change to its person. The proposal says in plain words what would change, for which agent or person, and for how long. A change lasts either until a stated moment or until the person changes it again. The person accepts or refuses it where they read it, without opening the settings.

A proposed change happens only when the person accepts it in Wica's interface. No agent can answer a proposal or a request for permission, neither its own nor that of another agent.

A command that an agent runs on the computer of a local Wica cannot reach the files of that Wica. Those files hold the key and the database, which give all the rights of the person, so a command that reads them could change permissions. Where the computer cannot keep a command away from them, Wica asks the person before every command, and no rule can allow commands in advance. A machine that joins a distant Wica keeps its own key away from its commands in the same way when its computer can. Otherwise it runs them as before, because its key does not carry the rights of the person.

When an agent whose resources are limited connects a Connector, one agreement covers both connecting it and giving it to that agent, and it says so. The person can also accept the connection alone. Since giving it changes a permission, the person accepts both together only in Wica's interface.

A proposal reaches only what its person may change, so it never loosens a rule of the instance or of an organization that the person does not administer.

A temporary change ends by itself at its stated moment, and the permission it replaced applies again.

### A secret goes from the person to Wica without passing through the agent

An agent never receives the value of a secret that a tool takes or makes. When a tool takes a secret, Wica asks the person for it in a field that Wica draws itself, because an agent that drew the field could read the value. The value goes straight from that field to the server, and the agent learns only whether the person gave it. A secret that Wica makes, such as a new API key, is shown once, to the person alone, because they have to copy it. A secret that the person gave to Wica is never shown again ([ADR 0013](0013-secrets.md)).

## Consequences

A person can ask in one sentence for what took a page of settings, and can still use that page, because both lead to the same service.

The code that answers the interface has to be taken apart, because the rules it holds move into the services. Agents get the tool of an action only once the rules of that action have moved.

For the tools of Wica, the check of the rules on tool calls moves too, from the part of Wica that runs the agent to the services. This includes the tools that act on a machine, which Wica checks before the call leaves for the machine. The tools of a Connector run outside Wica, so their check stays where it is.

An agent gets a tool for each of these actions, and the description of each tool takes room in what the model reads. Giving all of them to every conversation would make each reply cost more, so a conversation starts with only some of them and the agent finds the others by searching.

Each kind of permission needs an end date, because a change of permission can be temporary. Rules on tool calls, resources given to an agent and roles have none today.
