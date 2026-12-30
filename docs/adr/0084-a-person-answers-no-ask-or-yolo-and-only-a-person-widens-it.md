# 0084. What an agent does without asking is no, ask or yolo, and only a person changes it

Status: enforced, 2026-12-28, by a test that goes through every combination of answers over the levels against the rule below, by a test that lists what always asks and fails when something new erases for good without it, by tests in which an agent tries to widen its own permissions by every way it has and only makes a proposal, by a test that runs everything else an agent can do under yolo and fails when who or what has an access changed, and by the migration test, which opens a Wica of the version before on every database and compares each old rule with what now holds. The conformance suite of each storage holds how the answers are kept. That Wica warns before the first yolo is held by the browser checks. It replaces the section "Rules on tool calls cascade from the instance to the agent" of [ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md), and in [ADR 0056](0056-everything-a-person-can-do-is-a-tool.md) the default rules, the list of what always needs the person and temporary changes, except of a role. The same list was made longer by [ADR 0080](0080-the-screen-sets-wica-and-its-variables-only-start-it.md) and [ADR 0081](0081-one-way-in-at-a-time-and-accounts-that-belong-to-wica.md), and what they add to it, which always needs the administrator, now follows the answers too. It also replaces the rules of [ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md) by which a lower level only makes an answer stricter. [ADR 0096](0096-only-a-button-allows-a-call-and-the-four-answers-are-the-same-everywhere.md) replaces the section on "Always allow".

## Context

Rules on tool calls were a list of patterns with conditions, at four levels where a lower one could only be stricter ([ADR 0040](0040-one-authorization-system-for-every-resource-and-every-principal.md)). A person who had set one careful rule for all their agents could not let a single one do more. To know what a call would do, they had to read every rule and picture how they combined.

The person who sets a permission has never heard of a tool or a rule. They know their agents, their services and their computers.

A rule could name an agent, a Connector or a program that no longer existed, because it kept them in a text.

## Decision

### There are three answers, and none set means as above

- **No** refuses the call.
- **Ask** has the person agree to it each time.
- **Yolo** lets it go ahead without asking.

Where nobody set an answer, the level above decides. Where no level did, Wica asks about what changes something, and lets go ahead what only reads and what an agent does with what is its own, such as its notes and its timers.

An answer has no condition and no end date. It lasts until someone changes it.

### An answer is for whose calls, and for what

An answer is set for the whole instance, an organization, a person, one agent, or one program the person connected. It holds for everything there, or for one service, one machine or one action, or for one action of one service or machine. It is a row that references what it names, so it goes when that thing goes. The answer for a machine also covers the Connectors reached through it. An address Wica reaches is a machine of its own, answered for like any other.

### The most precise answer of the person holds, inside what the organization and the instance allow

Among the answers of a person and those of their agent, the one that names the call most precisely holds, whether it is wider or stricter. When two are as precise, the agent's holds. An answer of an organization or of the instance is a limit: nothing a person sets goes beyond it. It is also what holds when they set nothing. The limit an organization or the instance sets on a thing of its own holds for every agent that reaches the thing, whoever the agent belongs to.

A program follows what the person refuses or wants to be asked about. It goes ahead without asking only by an answer given to that program, because the person gave yolo to their agents and not to it.

### Yolo asks nothing, except before what erases for good

Under yolo an agent does everything without asking, the keys, the legal texts and the ways to sign in included. Five things always ask the person, whatever was answered: deleting their account, erasing another account, erasing a conversation, erasing something from a shelf, and deleting a skill. Something new that erases for good joins them.

A new agent is still made only when the person agrees to the sheet that shows it ([ADR 0074](0074-a-person-makes-an-agent-by-talking-with-it-before-it-exists.md)).

A yolo for everything leaves the more precise answers as they are. When some of them are stricter, Wica says how many and offers to remove them in one press.

Wica warns a person once, before the first yolo they set. An agent on yolo shows it wherever it is drawn.

### Only a person changes a permission

An agent, a script, a program and a key can only propose a change of permission, even under yolo, and the person accepts or refuses it in Wica's interface. A change of permission is a change of these answers, of what is given to an agent, of an access given to someone, of who belongs to an organization and with which role, and anything that makes a secret which gives access, such as a key. It is also any other change that lets someone or something in or keeps it out: pairing a computer, saying who may create an account and inviting someone, what a directory decides, a new place that receives the notifications, and disconnecting everything at once.

Whether a service, a skill or a machine is for one person, an organization or everyone is said by who has access to it ([ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md)) and by nothing else, so it is a change of permission too. What belongs to an organization or to the instance is open to other people from the start, so an agent does not make such a thing. It makes it for its person, then proposes to share it.

Removing a thing follows the answers, even when others had it, because it is a change of the thing. So does removing a passkey or a password.

An agent that makes another one passes on its own answers, never wider ones. To a copy of an agent someone else gives ([ADR 0109](0109-a-link-gives-a-copy-of-a-wicamarade.md)), it passes on only those that hold it back. An agent made by a program receives only what that program is refused or asked about.

When someone uses an agent that is not theirs, a person agrees to the calls that wait, never an agent ([ADR 0082](0082-what-is-shared-is-a-row-between-two-things-that-exist.md) says which person). Someone who manages an agent for its owner can make it do less without asking, and never more.

### "Always allow" gives yolo to exactly what was asked

A person who answers a request with "Always allow" sets yolo for all their agents, on that action of that service or that machine, and nothing around it. It is not offered when someone else asked for the call: the person agrees to that one call, because a lasting answer would go to whoever asks next.

### A change that is not understood whole is refused

Wica refuses a change of an answer or of an access that holds something it does not know, and changes nothing. Otherwise a misspelled word would leave a permission wider than the person believes.

## Consequences

A person can be careful in general and let one agent go ahead, or the other way round, in one press.

A person can no longer say that a call is allowed only with certain words in it, only from some conversation, or only until a date. When an older Wica is updated, a rule that allowed something with such a condition is dropped, so the call asks again. One that refused or asked with a condition now holds without it. Nothing becomes wider.

An agent that sets something up for an organization needs its person once more, to share it.

An organization that wants something never to happen sets No, and one that wants its members to decide sets nothing.

An agent on yolo that reads a text written by someone who means harm can act on it without anyone seeing it first. The warning says so, and the five things that erase for good still ask.
