# 0048. A machine asks its person about a request that its settings neither allow nor deny

Status: enforced, 2026-12-14, by the tests of a machine's tools reading and writing files under real settings, which hold the four answers, the rule each "always" answer writes in the person's own layout, a deny rule over an allow rule, the confirmation an allow rule keeps, and the refusal of the settings when nobody answers; by the tests of the question on the terminal; and by the tests that the settings leave undecided, and do not refuse, a command, a Local server or a destination they do not name. Commands, Local servers and destinations ask through the same path as files, which no test exercises for each of them. [ADR 0070](0070-a-computer-opens-its-shell-to-one-account.md) replaces what it says of asking about a command. On the computer of a local Wica, [ADR 0071](0071-the-person-opens-a-local-computer-from-the-page.md) lets the person open folders from the page too.

## Context

A machine makes the final decision on what it runs ([ADR 0012](0012-environment-machines.md)). Its settings, which its person writes, list the folders it exposes, the commands it allows and denies, the actions that need a confirmation on the machine itself, the Local servers it runs, and the destinations it forwards HTTP requests to ([ADR 0047](0047-machines-forward-http-requests.md)). By default these lists are empty, so the machine refuses everything.

Wica and the agent harness never see a machine's settings. An agent therefore asks for actions that the settings do not mention, and a person cannot list in advance every folder, command and destination their agents will need.

## Decision

### The machine asks on its command line

When a machine receives a request that its settings neither allow nor deny, it asks its person on its command line whether to accept it. The request waits for the answer. The machine asks in the same way before each of its actions, which are reading or writing a file, running a command, starting a Local server, forwarding an HTTP request and passing on the tools a program lends it ([ADR 0052](0052-a-machine-has-few-actions-and-every-use-composes-them.md), [ADR 0053](0053-a-machine-passes-on-the-tools-a-program-lends-it.md)).

### The person answers for this time or for always

The person picks one of four answers:

- accept this time, which runs the request and changes nothing else;
- always accept, which runs the request and writes into the machine's settings a rule that allows it;
- refuse this time, which refuses the request and changes nothing else;
- always refuse, which refuses the request and writes into the machine's settings a rule that denies it.

A rule that denies wins over a rule that allows. A rule that an answer writes allows an action without removing a confirmation that the person asked for: an action the settings say to confirm is still confirmed each time.

### Without anyone to answer, the request is refused

When the machine runs where nobody can answer, such as a service without a terminal, it refuses the request. The refusal goes back to Wica like any refusal by the machine's settings.

### The machine writes the rule of an answer into its own settings

The machine itself writes the rules that the answers create, next to the rules its person wrote. Wica never reads nor writes a machine's settings.

## Consequences

A person grows their machine's settings while they work, instead of writing them in advance.

A machine run as a service accepts only what its settings already allow.

A request waits while the person decides, so an agent waits for the answer, within the wait limit that the application sets.
