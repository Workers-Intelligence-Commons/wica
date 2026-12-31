# 0077. What makes a story notifies the person, until they see it

Status: enforced, 2026-12-26. The tests of the agents hold what notifies and what does not, the conformance suites hold that one process alone sends a notification and that a secret made twice at once is one, and a browser test holds that what was seen on another device leaves this one. What the push service of a browser's maker does with a message is not checked. [ADR 0094](0094-the-application-shows-notifications-over-its-connection.md) adds the computers where the application runs.

## Context

A person learns from Home what waits for them, once they look at Wica. A notification tells them while they look elsewhere ([ADR 0007](0007-agents-timers-notifications.md)). It may show on a locked screen, or on one that others see.

What a person has seen is kept for their account ([ADR 0075](0075-what-a-person-has-seen-is-kept-by-account.md)), so Wica knows when a notification tells them nothing new.

Browsers receive notifications through the push service of their maker. That service knows a server by a key pair. Browsers also count the messages that show nothing, and some end the subscription after a few.

## Decision

### The same things make a story and a notification

An agent notifies its person when it waits for their answer or their permission, when it stopped and waits for them, and when it chose to tell them something by itself. Agents of a channel that reached the limit of what they say to each other without the person ([ADR 0057](0057-an-agent-has-many-conversations-and-channels-gather-several.md)) notify too. A reply to something the person did never notifies. One rule decides what an agent chose to say, and both Home and the notifications read it.

### Reaching the day's limit of wake-ups is said once

An agent that reached its limit of wake-ups for the day cannot say so itself. Wica says it for the agent once a day, as a story and a notification. A timer that comes due after that is kept until the count starts again, and fires then once, whatever the number of times it missed. What a service, another agent or a script would have woken it with is lost, and the story says that too.

### What was seen or answered notifies nobody

A notification waits a moment before it goes, and does not go when its person saw or answered what it is about meanwhile, on any device. The same holds at the end of quiet hours. When Wica cannot tell, it notifies.

### Nobody waits for the notifications of another person

The notifications of one person leave one after the other, since each names what still waits. An address that does not answer delays only those of its own person, never those of others nor the clock that wakes the agents. A person can ask for a test only a few seconds after the last one.

### A notification leaves once what it is about is seen

Wica takes a notification back from every device of the person that allows it. It asks this of a device only a few times a day, and never of a browser that would end the subscription over it. Each new notification also names everything that still waits, so a device drops the rest by itself.

### A browser shows who, never what was said

A notification in a browser names the agent and says what it needs, for example that it asks something. It holds no word of the conversation. A place that only its person reads, such as their email, receives the words an agent chose for them.

### An agent's notifications gather

A browser shows one notification for each agent, however many things that agent has for the person.

### Permission is asked by a press alone

Wica asks the browser for its permission only when the person presses a button that says what it is for. Only the browser itself adds itself to the person's devices, never an agent or a program.

### Wica makes its own keys

Wica makes its key pair by itself the first time it needs it, and keeps it with its secrets ([ADR 0013](0013-secrets.md)). No setting gives one. A Wica that keeps no secrets offers no notifications in browsers.

## Consequences

Nobody sets anything up for browsers to be notified.

Each notification comes a few seconds late.

On a browser that does not allow it, or past the number of times a day, a notification stays on the screen until the person opens Wica there, presses it or puts it away.

When the master key of the secrets is lost, Wica makes other keys, and each browser subscribes again the next time its person opens Wica in it.
